import { describe, expect, it } from "vitest";
import { texts } from "./i18n.ts";
import { eInvoiceLines } from "./paketpositionen.ts";
import type { InvoiceDocumentLine } from "./types.ts";

// Positionen mit ausgeblendetem Preis (#2084) bündelt die E-Rechnung je Block und Steuersatz zu einer Paketposition

const de = texts("de");

function zeile(position: number, description: string, net: number, extra: Partial<InvoiceDocumentLine> = {}): InvoiceDocumentLine {
  return { position, description, quantity: 2000, unit: "Stk.", unitPrice: net / 2, taxRate: 1900, net, ...extra };
}

describe("Paketpositionen der E-Rechnung", () => {
  it("lässt Positionen ohne ausgeblendeten Preis, wie sie sind", () => {
    const lines = [zeile(1, "Beratung", 10_000, { heading: "Leistungen", subtotalAfter: true }), zeile(2, "Material", 5_000)];
    // Dazu nur die Nummer für BT-126, ohne Gliederung die Positionsnummer
    expect(eInvoiceLines(lines, de)).toEqual(lines.map((line) => ({ ...line, lineId: String(line.position) })));
  });

  it("fasst die Positionen ohne Preis eines Blocks zu einer Pauschale zusammen, benannt nach ihrer Überschrift", () => {
    const lines = [
      zeile(1, "Konzept", 80_000, { heading: "Paket Website", hidePrice: true }),
      zeile(2, "Gestaltung", 108_000, { hidePrice: true, discount: { kind: "prozent", value: 1000 }, unitPrice: 60_000 }),
      zeile(3, "Umsetzung", 100_000, { hidePrice: true, subtotalAfter: true }),
      zeile(4, "Schulung", 45_000, { heading: "Zusätzlich" }),
    ];
    expect(eInvoiceLines(lines, de)).toEqual([
      {
        position: 1,
        lineId: "1",
        description: "Paket Website",
        plainDetail: "2 Stk. Konzept\n2 Stk. Gestaltung\n2 Stk. Umsetzung",
        quantity: 1000,
        unit: "Psch.",
        unitPrice: 288_000,
        taxRate: 1900,
        net: 288_000,
      },
      { ...lines[3], lineId: "4" },
    ]);
  });

  it("trennt die Blöcke an der Zwischensumme und die Steuersätze innerhalb eines Blocks", () => {
    const lines = [
      zeile(1, "Fachbuch", 20_000, { heading: "Seminar", hidePrice: true, taxRate: 700 }),
      zeile(2, "Raummiete", 6_000, { hidePrice: true }),
      zeile(3, "Arbeitsheft", 40_000, { hidePrice: true, taxRate: 700 }),
      zeile(4, "Anfahrt", 5_000, { subtotalAfter: true }),
      zeile(5, "Handbuch", 9_000, { hidePrice: true, taxRate: 700 }),
      zeile(6, "Lernkarten", 3_000, { hidePrice: true, taxRate: 700, subtotalAfter: true }),
    ];
    const result = eInvoiceLines(lines, de);
    expect(result.map((l) => [l.position, l.description, l.taxRate, l.net])).toEqual([
      [1, "Seminar (7 %)", 700, 60_000],
      [2, "Seminar (19 %)", 1900, 6_000],
      [4, "Anfahrt", 1900, 5_000],
      // Der zweite Block hat keine eigene Überschrift: Er gehört noch zum Abschnitt „Seminar“
      [5, "Seminar", 700, 12_000],
    ]);
    expect(result[0]!.plainDetail).toBe("2 Stk. Fachbuch\n2 Stk. Arbeitsheft");
  });

  it("heißt ohne Überschrift Paket und nimmt den Text zur Position mit", () => {
    const lines = [zeile(1, "Aufbau", 30_000, { hidePrice: true, detail: "inkl. Abbau\nam selben Tag" }), zeile(2, "Abbau", 20_000, { hidePrice: true })];
    expect(eInvoiceLines(lines, de)).toMatchObject([
      { description: "Paket", plainDetail: "2 Stk. Aufbau\ninkl. Abbau\nam selben Tag\n2 Stk. Abbau", net: 50_000 },
    ]);
    expect(eInvoiceLines(lines, texts("en"))).toMatchObject([{ description: "Package", plainDetail: "2 pcs Aufbau\ninkl. Abbau\nam selben Tag\n2 pcs Abbau" }]);
  });

  it("nennt eine Überschrift mitten im Block als eigene Pauschale", () => {
    const lines = [
      zeile(1, "Konzept", 80_000, { heading: "Paket A", hidePrice: true }),
      zeile(2, "Gestaltung", 60_000, { hidePrice: true }),
      zeile(3, "Druck", 30_000, { heading: "Paket B", hidePrice: true }),
      zeile(4, "Versand", 10_000, { hidePrice: true, subtotalAfter: true }),
    ];
    expect(eInvoiceLines(lines, de).map((l) => [l.position, l.description, l.net])).toEqual([
      [1, "Paket A", 140_000],
      [3, "Paket B", 40_000],
    ]);
  });

  it("nennt die Artikelnummer; Bezeichnungen bleiben wörtlich, Formatierung im Text gilt je Position", () => {
    const lines = [
      zeile(1, "Kabel *rot* 3 m", 3_000, { hidePrice: true, itemNumber: "ET-1042", detail: "Länge *ab* Lager" }),
      zeile(2, "Stecker", 1_000, { hidePrice: true, detail: "Ende* offen" }),
    ];
    expect(eInvoiceLines(lines, de)[0]!.plainDetail).toBe(
      ["2 Stk. Kabel *rot* 3 m (Art.-Nr. ET-1042)", "Länge ab Lager", "2 Stk. Stecker", "Ende* offen"].join("\n"),
    );
  });

  it("behält bei Storno und Korrektur das Vorzeichen", () => {
    const lines = [zeile(1, "Aufbau", -30_000, { hidePrice: true }), zeile(2, "Abbau", -20_000, { hidePrice: true })];
    expect(eInvoiceLines(lines, de)).toMatchObject([{ unitPrice: -50_000, net: -50_000, quantity: 1000 }]);
  });

  it("bündelt in einer Korrektur Gutschrift und Nachberechnung getrennt", () => {
    const lines = [
      zeile(1, "Konzept", -80_000, { heading: "Paket Website", hidePrice: true }),
      zeile(2, "Konzept neu", 90_000, { hidePrice: true }),
      zeile(3, "Gestaltung", -20_000, { hidePrice: true, subtotalAfter: true }),
    ];
    expect(eInvoiceLines(lines, de).map((l) => [l.position, l.description, l.net])).toEqual([
      [1, "Paket Website", -100_000],
      [2, "Paket Website", 90_000],
    ]);
  });

  it("bündelt den Abzug einer Abschlagsrechnung nie", () => {
    const abzug = zeile(2, "Abschlagsrechnung RE-2026-0001", -10_000, { hidePrice: true, deductionOf: "RE-2026-0001" });
    const result = eInvoiceLines([zeile(1, "Aufbau", 30_000, { hidePrice: true }), abzug], de);
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual({ ...abzug, lineId: "2" });
  });
});
