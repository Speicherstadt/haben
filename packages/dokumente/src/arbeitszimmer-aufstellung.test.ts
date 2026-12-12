import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arbeitszimmerAufstellung, type AufstellungKostenzeile } from "@haben/core";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { arbeitszimmerAufstellungPdfData, buildArbeitszimmerAufstellungPdf } from "./arbeitszimmer-aufstellung.ts";

/*
 * Das Blatt der Jahresaufstellung (#2934) als PDF: Es entsteht, der Text ist extrahierbar, und was auf dem Blatt steht, ist
 * die Summe, die die reine Funktion geliefert hat. Keine Zahl der Vorlage entsteht aus einer eigenen Rechnung.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-arbeitszimmer-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const flaeche = { arbeitszimmer: 14.77, wohnung: 80.42, prozent: 1_837 };

function zeile(over: Partial<AufstellungKostenzeile> = {}): AufstellungKostenzeile {
  return {
    bezeichnung: "Miete Arbeitszimmer",
    beleg: "MB-1",
    datum: "2026-02-10",
    netto: 18_370,
    steuer: 3_490,
    betrieblich: 18_370,
    privat: 81_630,
    konto: "4288",
    zeile: "E6003101",
    flaeche,
    ...over,
  };
}

const aufstellung = () =>
  arbeitszimmerAufstellung({
    jahr: 2026,
    zeitraeume: [{ von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] }],
    kosten: [zeile(), zeile({ datum: "2026-03-10", betrieblich: 12_000, privat: 36_000, bezeichnung: "Abschlag März" })],
    pauschale: { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6] },
  });

describe("Jahresaufstellung Arbeitszimmer als PDF", () => {
  it("formatiert Fläche je Zeile, Summen und die Pauschale aus den gelieferten Zahlen", () => {
    const d = arbeitszimmerAufstellungPdfData(aufstellung(), "Testfirma", "2026-12-31");
    expect(d.bloecke[0]!.zeilen[0]!.flaeche).toBe("14,77 von 80,42 qm");
    expect(d.bloecke[0]!.zeilen[0]!.prozent).toBe("18,37 %");
    expect(d.bloecke[0]!.summeBetrieblich).toBe("303,70");
    expect(d.bloecke[0]!.summePrivat).toBe("1.176,30");
    expect(d.bloecke[0]!.zeilen[0]!.vermerk).toContain("183,70 € netto");
    expect(d.pauschale?.betrag).toBe("630,00");
    expect(d.pauschale?.monate).toBe("1, 2, 3, 4, 5, 6");
    expect(d.erstellt).toBe("Erstellt am 31.12.2026");
  });

  it("erzeugt ein PDF/A mit Text, in dem die Zeiträume und ihre Summen stehen", async () => {
    const pdf = buildArbeitszimmerAufstellungPdf(aufstellung(), "Testfirma", "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1_000);
    const doc = await PDFDocument.load(pdf);
    // Fenstertitel wie bei der BWA: Titel und Betrieb, damit das Blatt in einem PDF-Betrachter zuzuordnen ist
    expect(doc.getTitle()).toBe("Jahresaufstellung häusliches Arbeitszimmer 2026 Testfirma");
    expect(doc.getPageCount()).toBe(1);

    const text = pdfText(pdf);
    expect(text).toContain("Jahresaufstellung häusliches Arbeitszimmer 2026");
    expect(text).toContain("Januar bis Juni");
    expect(text).toContain("Summe Januar bis Juni");
    expect(text).toContain("303,70");
    expect(text).toContain("1.176,30");
    expect(text).toContain("14,77 von 80,42 qm");
    expect(text).toContain("630,00");
    expect(text).toContain("E6003101");
    // Die zwei Wege stehen nie addiert da: 303,70 + 630,00 = 933,70 gibt es auf dem Blatt nicht
    expect(text).not.toContain("933,70");
  });

  it("druckt den Pauschalenblock nur, wenn eine Pauschale gebucht ist", async () => {
    const ohne = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [zeile()], pauschale: null });
    expect(arbeitszimmerAufstellungPdfData(ohne, "Testfirma", "2026-12-31").pauschale).toBeNull();
    const pdf = buildArbeitszimmerAufstellungPdf(ohne, "Testfirma", "2026-12-31");
    const text = pdfText(pdf);
    expect(text).toContain("Zeitraum Jahr");
    expect(text).not.toContain("Jahrespauschale statt tatsächlicher Kosten");
  });

  it("setzt Texte ohne Typst-Quellcode auszuführen", async () => {
    const d = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [],
      kosten: [zeile({ bezeichnung: `#panic("kein Code") ${"Muster ".repeat(30)}`, beleg: `"] #panic("x")` })],
      pauschale: null,
    });
    const pdf = buildArbeitszimmerAufstellungPdf(d, 'Firma "mit" #Zeichen', "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdfText(pdf)).toContain("kein Code");
  });
});
