import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildCashBookPdf } from "./cash-book.ts";
import { createRenderClient, RenderLimitError, RenderProcessError } from "./render-client.ts";

/* Grenzen des Render-Prozesses für eingebaute Vorlagen (satz.ts) und die Fehler, an denen er sie meldet. Alle Daten sind erfunden. */

const ordner = mkdtempSync(join(tmpdir(), "haben-grenzen-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

const auftrag = { workspace: ordner, main: join(ordner, "x.typ"), data: {}, files: [] };
const scheitert = async (rumpf: string, grenzen: { timeoutMs?: number; maxMemoryBytes?: number }) => {
  const workerPath = join(ordner, `worker-${crypto.randomUUID()}.ts`);
  writeFileSync(workerPath, `process.on("message", () => { ${rumpf} });`);
  const client = createRenderClient({ workerPath, ...grenzen });
  try {
    return await client.renderPdf(auftrag, "2026-10-02").then(
      () => null,
      (fehler: unknown) => fehler,
    );
  } finally {
    client.close();
  }
};

describe("Fehler, an denen satz.ts die Ursache erkennt", () => {
  it("Zeit- und Speichergrenze melden RenderLimitError, ein Absturz nicht", async () => {
    expect(await scheitert("", { timeoutMs: 300 })).toBeInstanceOf(RenderLimitError);
    expect(await scheitert("globalThis.x = Buffer.alloc(200 * 1024 * 1024, 1);", { maxMemoryBytes: 150 * 1024 * 1024 })).toBeInstanceOf(RenderLimitError);
    const absturz = await scheitert("process.exit(1);", {});
    expect(absturz).toBeInstanceOf(RenderProcessError);
    expect(absturz).not.toBeInstanceOf(RenderLimitError);
  }, 20_000);
});

describe("Grenzen für eingebaute Vorlagen", () => {
  it("setzt ein Kassenbuch mit 5.000 Zeilen, das mehr braucht als die Vorschau darf", async () => {
    const entries = Array.from({ length: 5_000 }, (_, i) => ({
      number: i + 1,
      date: "2026-03-02",
      recordedOn: "2026-03-02",
      label: "Bareinnahme Rechnung",
      text: `Rechnung 2026-${i + 1}, Briefmarken und Büromaterial`,
      reference: `2026-${i + 1}`,
      amount: 119,
      balance: 119 * (i + 1),
      contraAccounts: ["8400"],
      taxes: [],
      taxNote: "",
      evidence: null,
      reversed: false,
      partner: "Nordwerk GmbH",
    }));
    const zeitraum = { von: "2026-01-01", bis: "2026-12-31" };
    const bericht = { firma: "Nordlicht Software GmbH", kontenrahmen: "SKR03" as const, zeitraum, stand: "2027-01-03", opening: 0, closing: 595_000, entries };
    const pdf = await buildCashBookPdf(bericht as unknown as Parameters<typeof buildCashBookPdf>[0]);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
  }, 120_000);
});
