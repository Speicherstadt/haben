import { DEFAULT_OPTIONS, EINGEBAUTE_LAYOUTS, layoutVarianten } from "@haben/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { dunningPdfData } from "./dunning.ts";
import { layoutTemplate, pdfData, templateInputs } from "./pdf.ts";
import { createRenderClient } from "./render-client.ts";
import { sampleDocument } from "./samples.ts";
import type { Buyer } from "./types.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Das Anschriftfeld endet nach DIN 5008 Form B 90 mm von oben. Mit Abteilung (#3958), c/o und Land hat der Empfängerblock
 * sieben Zeilen; auch die letzte, das Land, muss im Fenster stehen. Gemessen mit pdftotext -bbox, 1 mm Luft für die
 * Unterlänge der Schriftbox.
 */
const templates = join(PACKAGE_DIR, "templates");
const client = createRenderClient({ timeoutMs: 20_000 });
afterAll(() => client.close());

let vorhanden = true;
try {
  execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
} catch {
  vorhanden = false;
}

/** Unterkante des Wortes in mm von oben auf der ersten Seite */
function unterkante(pdf: Uint8Array, wort: string): number {
  const dir = mkdtempSync(join(tmpdir(), "haben-anschrift-"));
  try {
    writeFileSync(join(dir, "beleg.pdf"), pdf);
    const html = execFileSync("pdftotext", ["-bbox", "-f", "1", "-l", "1", join(dir, "beleg.pdf"), "-"], { encoding: "utf8" });
    return (Number(html.match(new RegExp(`yMax="([\\d.]+)">${wort}</word>`))?.[1]) * 25.4) / 72;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const buyer: Buyer = {
  name: "Nordwerk GmbH",
  adresszusatz: "c/o Musterhaus",
  strasse: "Hafenweg 3",
  plz: "1010",
  ort: "Wien",
  land: "AT",
  ansprechpartner: { name: "Mara Beispiel", abteilung: "Einkauf" },
};

const rechnung = sampleDocument({ buyer });
const belege = {
  beleg: pdfData(rechnung),
  mahnung: dunningPdfData({
    level: 1,
    date: "2026-10-16",
    dueDate: "2026-10-26",
    seller: rechnung.seller,
    buyer,
    invoice: { number: "2026-034", issueDate: "2026-09-02", dueDate: "2026-09-16" },
    amounts: { open: 10_000, fee: 0, flatFee: 0, interest: 0, interestRate: 0, interestDays: 0, total: 10_000 },
    intro: "Bitte zahlen.",
    closing: "",
  }),
};

describe.skipIf(!vorhanden)("Empfängerblock mit Abteilung bleibt im Anschriftfeld (#3958)", () => {
  async function erwarteImFenster(vorlage: "beleg" | "mahnung", datei: string, letterhead: Parameters<typeof templateInputs>[1]) {
    const data = templateInputs(belege[vorlage], letterhead);
    const pdf = await client.renderPdf({ workspace: templates, main: join(templates, datei), data, files: [] }, "2026-10-16");
    expect(unterkante(pdf, "ÖSTERREICH")).toBeLessThan(91);
  }

  for (const vorlage of ["beleg", "mahnung"] as const) {
    for (const layout of EINGEBAUTE_LAYOUTS)
      it(`${vorlage}, ${layout.id} in allen Varianten`, async () => {
        for (const optionen of layoutVarianten(layout)) {
          const letterhead = { options: { ...DEFAULT_OPTIONS }, layout: { id: layout.id, optionen } };
          await erwarteImFenster(vorlage, layoutTemplate(vorlage, letterhead), letterhead);
        }
      });

    it(`${vorlage} ohne Layout`, () => erwarteImFenster(vorlage, vorlage === "beleg" ? "rechnung.typ" : "mahnung.typ", { options: { ...DEFAULT_OPTIONS } }));
  }
});
