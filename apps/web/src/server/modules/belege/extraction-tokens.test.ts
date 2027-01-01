import { PdfError } from "@speicherstadt/pdf";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentKind } from "../../storage.ts";
import { ANTHROPIC_FORMAT } from "./extraction-anthropic-format.ts";
import { extractWithAnthropic } from "./extraction-anthropic.ts";
import { CLAUDE_PDF, estimateTokens, limitGate, NO_LIMITS } from "./extraction-limits.ts";
import { extractWithOpenAiCompatible } from "./extraction-openai.ts";
import { EXTRACTION_INSTRUCTIONS } from "./extraction-schema.ts";
import { pdfDienst, schliesseBelegseiten } from "./pdf-dienst.ts";
import { completion, startTestService } from "./test-ki-dienst.ts";
import { textPdf } from "./test-text-pdf.ts";

/*
 * Die Schätzung vor dem Senden liegt eher zu hoch als zu niedrig, sonst halten die Grenzen aus den Einstellungen nicht
 * (#1735). Verglichen wird mit dem, was Claude zählt: gemessen am 2027-01-01 an erfundenen Belegen mit Opus 5.6, die
 * Antworten auch mit 5.5, und für Bilder mit der Doku von Anthropic. Die Werte von Haben stehen hier absichtlich nicht.
 */

vi.mock("../../env.ts", () => ({ env: () => ({}) }));
afterAll(schliesseBelegseiten);
afterEach(() => {
  vi.restoreAllMocks();
});

/** Anweisung und Schema: 1,97 Zeichen je Token */
const FEST = (EXTRACTION_INSTRUCTIONS.length + JSON.stringify(ANTHROPIC_FORMAT.schema).length) / 1.97;
/** Rechnungstext, dicht mit Zahlen: 1,6 Zeichen je Token */
const textTokens = (text: string) => text.length / 1.6;
/** https://platform.claude.com/docs/en/build-with-claude/vision#evaluate-image-size */
const GROSSES_FOTO = 4_784;
/** Je Seite eines PDFs, der Text kommt dazu: https://platform.claude.com/docs/en/build-with-claude/pdf-support */
const SEITENBILD = 1_568;
/** Die längste Antwort auf eine Rechnung mit wenigen Zeilen, auf einen Kassenbon als Foto und auf 60 Zeilen */
const ANTWORT = { rechnung: 1_739, kassenbon: 1_982, sechzigZeilen: 4_527 };

const CONFIG = { provider: "anthropic", model: "claude-test", apiKey: "test" } as const;

/** Die geschätzten Tokens; gesendet wird nichts */
async function geschaetzt(bytes: Uint8Array, kind: DocumentKind): Promise<number> {
  const tor = vi.fn(async (_tokens: number | null) => {
    throw new Error("nur schätzen");
  });
  await expect(extractWithAnthropic(CONFIG, bytes, kind, tor)).rejects.toThrow("nur schätzen");
  const tokens = tor.mock.calls[0]![0];
  expect(tokens).not.toBeNull();
  return tokens!;
}

const zeilen = (anzahl: number) =>
  Array.from({ length: anzahl }, (_, i) => `${i + 1}  Kabelkanal 40 x 60 mm, grau  3 Stk  12,40 EUR  37,20 EUR  19 %`).join("\n");

describe("Anthropic: geschätzte Tokens", () => {
  it("decken eine gewöhnliche Rechnung", async () => {
    const text = `Musterwerke GmbH\nRechnung RE-2026-0815 vom 15.09.2026\n${zeilen(5)}\nSumme 221,34 EUR`;
    const gezaehlt = FEST + SEITENBILD + textTokens(text) + ANTWORT.rechnung;
    const tokens = await geschaetzt(textPdf([text]), "pdf");
    expect(tokens).toBeGreaterThanOrEqual(gezaehlt);
    expect(tokens, "höchstens das Doppelte, sonst bremsen die Grenzen unnötig").toBeLessThan(2 * gezaehlt);
  });

  it("decken ein großes Foto", async () => {
    expect(await geschaetzt(new Uint8Array([0xff, 0xd8, 0xff]), "jpeg")).toBeGreaterThanOrEqual(FEST + GROSSES_FOTO + ANTWORT.kassenbon);
  });

  it("zählen ein Foto mit dem Höchstwert für Bilder, nicht mit dem für die Seite eines PDFs", async () => {
    const foto = await geschaetzt(new Uint8Array([0xff, 0xd8, 0xff]), "jpeg");
    expect(foto - (await geschaetzt(textPdf([""]), "pdf"))).toBeGreaterThanOrEqual(GROSSES_FOTO - SEITENBILD);
  });

  it("decken allein für die Antwort die längste gemessene", () => {
    expect(estimateTokens(CLAUDE_PDF, { textChars: 0, images: 0 })).toBeGreaterThanOrEqual(ANTWORT.sechzigZeilen);
  });

  it("decken die lange Antwort auf eine Rechnung mit 60 Positionen", async () => {
    const seiten = [zeilen(30), zeilen(30)];
    expect(await geschaetzt(textPdf(seiten), "pdf")).toBeGreaterThanOrEqual(FEST + 2 * SEITENBILD + textTokens(seiten.join("")) + ANTWORT.sechzigZeilen);
  });

  it("zählen alle 600 Seiten, die die API je Anfrage annimmt", async () => {
    const seiten = Array.from({ length: 600 }, () => zeilen(2));
    expect(await geschaetzt(textPdf(seiten), "pdf")).toBeGreaterThanOrEqual(FEST + 600 * SEITENBILD + textTokens(seiten.join("")) + ANTWORT.rechnung);
  });

  it("zählen alle Seiten auch, wenn die Zeit für ihren Text nicht reicht", async () => {
    const seiten = Array.from({ length: 20 }, () => zeilen(40));
    vi.spyOn(pdfDienst().leser, "pageText").mockRejectedValueOnce(new PdfError("timeout"));
    expect(await geschaetzt(textPdf(seiten), "pdf")).toBeGreaterThanOrEqual(FEST + 20 * SEITENBILD + textTokens(seiten.join("")) + ANTWORT.rechnung);
  });

  it("gelten für ein kaputtes PDF als eine Seite, statt die Auslesung zu verhindern", async () => {
    expect(await geschaetzt(new TextEncoder().encode("%PDF-1.4 kaputt"), "pdf")).toBeGreaterThanOrEqual(FEST + SEITENBILD + ANTWORT.rechnung);
  });
});

describe.each(["busy", "timeout"] as const)("Anthropic: Der PDF-Leser kann weder Text noch Seiten lesen (%s)", (grund) => {
  async function auslesen(limits: Partial<typeof NO_LIMITS>) {
    const dienst = await startTestService(() => ({ status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "ausgelastet" } } }));
    vi.stubEnv("ANTHROPIC_BASE_URL", dienst.baseUrl.replace(/\/v1$/, ""));
    const { leser } = pdfDienst();
    vi.spyOn(leser, "pageText").mockRejectedValueOnce(new PdfError("timeout"));
    vi.spyOn(leser, "pageCount").mockResolvedValueOnce(1).mockRejectedValueOnce(new PdfError(grund));
    const tor = limitGate({ limits: { ...NO_LIMITS, ...limits }, sent: [], now: Date.now, sleep: async () => {}, paused: async () => false });
    try {
      const fehler: unknown = await extractWithAnthropic(CONFIG, textPdf(["Rechnung"]), "pdf", tor).catch((e) => e);
      return { fehler, gesendet: dienst.requests.length };
    } finally {
      vi.unstubAllEnvs();
      await dienst.close();
    }
  }

  it.each([{ maxTokensPerRequest: 1_000_000 }, { tokensPerMinute: 1_000_000 }])(
    "mit %o bleibt der Beleg liegen, statt zu niedrig zu schätzen",
    async (limits) => {
      expect(await auslesen(limits)).toMatchObject({ fehler: { reason: "pdf-ausgelastet" }, gesendet: 0 });
    },
  );

  it("ohne Grenze für Tokens geht der Beleg raus", async () => {
    expect(await auslesen({ requestsPerMinute: 10 })).toMatchObject({ fehler: { status: 429 }, gesendet: 1 });
  });
});

describe("OpenAI-kompatibel: geschätzte Tokens", () => {
  it("folgen nicht den Werten von Claude: 3 Zeichen je Token, 1.600 je Bild, 1.000 für die Antwort", async () => {
    const tor = vi.fn(async (_tokens: number | null) => {});
    const senden = vi.fn(async (_adresse: unknown, _anfrage?: RequestInit) => Response.json(completion("keine Felder")));
    const config = {
      provider: "openai-compatible",
      model: "qwen2.5vl:7b",
      endpoint: "http://127.0.0.1:1/v1/chat/completions",
      apiKey: null,
      timeoutMs: 5_000,
      maxPages: 2,
      input: "bild",
      extraBody: {},
    } as const;
    const deps = { fetch: senden as unknown as typeof fetch, pdfToImages: vi.fn(), pdfToText: vi.fn() };
    await expect(extractWithOpenAiCompatible(config, new Uint8Array(3_000), "jpeg", tor, null, deps)).rejects.toThrow("passt nicht zum Belegschema");
    const anfrage = String(senden.mock.calls[0]![1]!.body);
    const bild = /data:image\/jpeg;base64,[A-Za-z0-9+/=]+/.exec(anfrage)![0];
    expect(tor.mock.calls[0]![0]).toBe(Math.ceil((anfrage.length - bild.length) / 3) + 1_600 + 1_000);
  });
});
