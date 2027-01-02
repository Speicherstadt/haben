import { PdfError } from "@speicherstadt/pdf";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentKind } from "../../storage.ts";
import { ANTHROPIC_FORMAT } from "./extraction-anthropic-format.ts";
import { extractWithAnthropic } from "./extraction-anthropic.ts";
import { CLAUDE_PDF, estimateTokens, limitGate, NO_LIMITS } from "./extraction-limits.ts";
import { openAiRates } from "./extraction-openai-tokens.ts";
import { extractWithOpenAiCompatible } from "./extraction-openai.ts";
import { EXTRACTION_INSTRUCTIONS } from "./extraction-schema.ts";
import { pdfDienst, schliesseBelegseiten } from "./pdf-dienst.ts";
import { pdfToPageImages } from "./pdf-pages.ts";
import { pdfPageTexts } from "./pdf-seitentext.ts";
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
  const OPENAI = {
    provider: "openai-compatible",
    model: "qwen2.5vl:7b",
    endpoint: "http://127.0.0.1:1/v1/chat/completions",
    apiKey: null,
    timeoutMs: 5_000,
    maxPages: 4,
    input: "text-und-bild",
    extraBody: {},
  } as const;

  /** Kopf eines JPEG ohne Bilddaten; mehr liest Haben für die Maße nicht */
  function foto(breite: number, hoehe: number): Uint8Array {
    const kopf = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3, 0, 0, 0]);
    kopf.writeUInt16BE(hoehe, 7);
    kopf.writeUInt16BE(breite, 9);
    return new Uint8Array(kopf);
  }

  /** Liest einen Beleg aus; der Dienst gibt erst `antworten` zurück, dann eine ohne Felder */
  async function senden(model: string, bytes: Uint8Array, kind: DocumentKind, antworten: Response[] = []) {
    const tor = vi.fn(async (_tokens: number | null) => {});
    const dienst = vi.fn(async (_adresse: unknown, _anfrage?: RequestInit) => antworten.shift() ?? Response.json(completion("keine Felder")));
    const deps = { fetch: dienst as unknown as typeof fetch, pdfToImages: pdfToPageImages, pdfToText: pdfPageTexts };
    await expect(extractWithOpenAiCompatible({ ...OPENAI, model }, bytes, kind, tor, null, deps)).rejects.toThrow("passt nicht zum Belegschema");
    return { tor, body: (nr: number) => String(dienst.mock.calls[nr]![1]!.body) };
  }

  const ohneBilder = (body: string) => body.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, "").length;

  /** Die geschätzten Tokens der ersten Anfrage und die Zeichen, die sie ohne ihre Bilder hat */
  async function anfrage(model: string, bytes: Uint8Array, kind: DocumentKind) {
    const { tor, body } = await senden(model, bytes, kind);
    return { tokens: tor.mock.calls[0]![0]!, zeichen: ohneBilder(body(0)) };
  }

  it.each(["qwen2.5vl:7b", "gpt-4o", "gpt-5.1", "gpt-5", "gpt-oss:20b", "gpt-35-turbo", "openai/gpt-4.1"])(
    "%s behält 3 Zeichen je Token, 1.600 je Bild, 1.000 für die Antwort",
    async (model) => {
      const { tokens, zeichen } = await anfrage(model, foto(4_032, 3_024), "jpeg");
      expect(tokens).toBe(Math.ceil(zeichen / 3) + 1_600 + 1_000);
    },
  );

  /*
   * Gerechnet nach https://developers.openai.com/api/docs/guides/images-vision: Felder zu 32 × 32 Pixeln mal 1,2, ohne `detail`.
   * GPT-5.2 verkleinert auf 2.048 Pixel, GPT-5.4 auf 2.500 Felder, GPT-5.5 auf 10.000; ab GPT-5.6 bleibt die volle Größe.
   */
  it.each([
    ["gpt-5.2", "Foto mit 12 Megapixeln", foto(4_032, 3_024), 3_687],
    ["gpt-5.4-mini", "Foto mit 12 Megapixeln", foto(4_032, 3_024), 2_942],
    ["gpt-5.5", "Foto mit 24 Megapixeln", foto(5_712, 4_284), 11_868],
    ["gpt-5.6-terra", "Foto mit 12 Megapixeln", foto(4_032, 3_024), 14_364],
    ["openai/gpt-6.2-sol", "Foto mit 24 Megapixeln", foto(4_284, 5_712), 28_784],
    ["GPT-6-luna", "langer Kassenbon", foto(900, 6_000), 6_543],
  ])("%s deckt das Bild: %s", async (model, _bild, bytes, bild) => {
    const { tokens } = await anfrage(model, bytes, "jpeg");
    const ohneBild = (await anfrage(model, foto(1, 1), "jpeg")).tokens;
    expect(tokens - ohneBild).toBeGreaterThanOrEqual(bild);
    expect(tokens - ohneBild, "höchstens das Eineinhalbfache, sonst bremsen die Grenzen unnötig").toBeLessThan(1.5 * bild);
  });

  it.each(["gpt-5.2", "gpt-5.5", "gpt-6.3-astra"])("%s deckt jede Seite eines PDFs: A4 hat 36 × 50 Felder", async (model) => {
    const [eine, drei] = [await anfrage(model, textPdf([""]), "pdf"), await anfrage(model, textPdf(["", "", ""]), "pdf")];
    expect(drei.tokens - eine.tokens).toBeGreaterThanOrEqual(2 * 2_160);
    expect(drei.tokens - eine.tokens).toBeLessThan(2 * 2 * 2_160);
  });

  /*
   * o200k_base fasst höchstens drei Ziffern zusammen und zählt Satzzeichen einzeln (tiktoken_ext/openai_public.py in
   * https://github.com/openai/tiktoken): Solche Zeilen haben mindestens ein Token je 2,16 Zeichen.
   */
  it("neueres GPT deckt den Text und die lange Antwort auf eine Rechnung mit 60 Positionen", async () => {
    const seiten = [zeilen(30), zeilen(30)];
    const leer = await anfrage("gpt-5.6-sol", textPdf(["", ""]), "pdf");
    const voll = await anfrage("gpt-5.6-sol", textPdf(seiten), "pdf");
    expect(voll.tokens - leer.tokens).toBeGreaterThanOrEqual(seiten.join("").length / 2.16);
    expect(openAiRates("gpt-5.6-sol", []).answer).toBeGreaterThanOrEqual(ANTWORT.sechzigZeilen);
  });

  it("neueres GPT rechnet mit dem Höchstwert, wenn das Foto keine Maße nennt", async () => {
    const { tokens } = await anfrage("gpt-5.5", new Uint8Array([0xff, 0xd8, 0xff]), "jpeg");
    const ohneBild = (await anfrage("gpt-5.5", foto(1, 1), "jpeg")).tokens;
    expect(tokens - ohneBild).toBeGreaterThanOrEqual(12_000);
  });

  it("neueres GPT zählt ein WebP mit seinen Maßen", async () => {
    const webp = (breite: number, hoehe: number) => {
      const kopf = Buffer.alloc(40);
      kopf.write("RIFF", 0, "latin1");
      kopf.write("WEBPVP8X", 8, "latin1");
      kopf.writeUIntLE(breite - 1, 24, 3);
      kopf.writeUIntLE(hoehe - 1, 27, 3);
      return new Uint8Array(kopf);
    };
    const [gross, klein] = [await senden("gpt-5.6-terra", webp(4_032, 3_024), "webp"), await senden("gpt-5.6-terra", webp(1, 1), "webp")];
    const bild = gross.tor.mock.calls[0]![0]! - klein.tor.mock.calls[0]![0]!;
    expect(bild).toBeGreaterThanOrEqual(14_364);
    expect(bild).toBeLessThan(1.5 * 14_364);
    expect(gross.body(0)).toContain("data:image/webp;base64,");
  });

  it("neueres GPT rechnet mit der größten Seite, auch wenn ein schmaler Bon davor liegt", () => {
    expect(openAiRates("gpt-5.5", [200 * 1_600, 1_131 * 1_600]).perImage).toBeGreaterThanOrEqual(2_160);
  });

  it("neueres GPT zählt das Bild auch, wenn Haben ohne strukturierte Ausgabe noch einmal fragt", async () => {
    const abgelehnt = Response.json({ error: { message: "response_format wird nicht unterstützt" } }, { status: 400 });
    const { tor, body } = await senden("gpt-5.6-terra", foto(4_032, 3_024), "jpeg", [abgelehnt]);
    expect(tor).toHaveBeenCalledTimes(2);
    expect(tor.mock.calls[1]![0]! - ohneBilder(body(1)) / 2).toBeGreaterThanOrEqual(14_364 + ANTWORT.sechzigZeilen);
  });

  it("neueres GPT schätzt im reinen Textmodus ohne Bild", () => {
    expect(openAiRates("gpt-6-luna", []).perImage).toBe(0);
  });
});
