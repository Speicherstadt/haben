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

const flaeche = { arbeitszimmer: 16, wohnung: 48, prozent: 3_334 };

function zeile(over: Partial<AufstellungKostenzeile> = {}): AufstellungKostenzeile {
  return {
    bezeichnung: "Miete Arbeitszimmer",
    beleg: "MB-1",
    datum: "2026-02-10",
    netto: 33_340,
    steuer: 6_335,
    betrieblich: 33_340,
    privat: 66_660,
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
    expect(d.bloecke[0]!.zeilen[0]!.flaeche).toBe("16,00 von 48,00 qm");
    expect(d.bloecke[0]!.zeilen[0]!.prozent).toBe("33,34 %");
    expect(d.bloecke[0]!.summeBetrieblich).toBe("453,40");
    expect(d.bloecke[0]!.summePrivat).toBe("1.026,60");
    expect(d.bloecke[0]!.zeilen[0]!.vermerk).toBe("4288 · E6003101 · 333,40 € netto · 63,35 € USt");
    expect(d.unterzeile).toContain("Die USt im Vermerk ist die Umsatzsteuer des Belegs, nicht der abziehbare Teil (§ 15 Abs. 4 UStG)");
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
    expect(text).toContain("453,40");
    expect(text).toContain("1.026,60");
    expect(text).toContain("16,00 von 48,00 qm");
    expect(text).toContain("630,00");
    expect(text).toContain("E6003101");
    // Die zwei Wege stehen nie addiert da: 453,40 + 630,00 = 1.083,40 gibt es auf dem Blatt nicht
    expect(text).not.toContain("1.083,40");
  });

  // N3 (#3000): Die Pauschale steht auf dem Blatt, wie sie gebucht ist; 1.260 € und 105 € stehen nur im Gesetzeszitat
  it("N3: zeigt die gebuchte Pauschale und rechnet 1.260 € und 105 € nicht nach", async () => {
    // Neun gebuchte Monate, gebucht sind 1.050,00 € — nach der Regel wären es 9 × 105,00 € = 945,00 €. Genau diese
    // Abweichung zeigt, dass das Blatt den gebuchten Betrag nimmt und nicht den Satz nachrechnet.
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [
        { von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] },
        { von: 10, bis: 12, monate: [10, 11, 12] },
      ],
      kosten: [zeile()],
      pauschale: { betrag: 105_000, monate: [1, 2, 3, 4, 5, 6, 10, 11, 12] },
    });
    const d = arbeitszimmerAufstellungPdfData(a, "Testfirma", "2026-12-31");
    expect(d.pauschale?.betrag).toBe("1.050,00");
    expect(d.pauschale?.monate).toBe("1, 2, 3, 4, 5, 6, 10, 11, 12");
    // Der Satz bleibt wörtlich (§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG); seine Zahlen sind die des Gesetzes
    expect(d.pauschale?.satz).toContain("Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 €");
    expect(d.pauschale?.satz).toContain("§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG");

    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31"));
    expect(text).toContain("Jahrespauschale 2026, gebuchte Monate: 1, 2, 3, 4, 5, 6, 10, 11, 12");
    expect(text).toContain("1.050,00");
    expect(text).toContain("1.260 €");
    // Nachgerechnet steht auf dem Blatt nichts: Der Betrag für neun Monate (9 × 105,00 € = 945,00 €) kommt nicht vor
    expect(text).not.toContain("945,00");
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
