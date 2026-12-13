import { formatEuro } from "@haben/core";
import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS, toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Abrechnung über einen Zeitraum (#3005): In Haben sind Vorauszahlungen und Abschläge schon beim Bezahlen Aufwand
 * (#3012). Die Abrechnung trägt daher nur die Differenz — ein Guthaben als Gutschrift über den negativen Betrag
 * („Erstattet bereits Bezahltes“), eine Nachzahlung als Beleg über den positiven. Die Kosten stehen nicht als Betrag,
 * sonst zählten die Abschläge doppelt. Geprüft wird am Ergebnis von `toFields`, weil dort der Betrag des Belegs
 * entsteht. Alle Beträge hier sind erfunden.
 */

const base: Extraction = {
  lieferant: "Beispiel Stadtwerke",
  lieferantUstId: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "AB-2026-0815",
  belegdatum: "2026-01-15",
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: false,
  // Der Beleg druckt als Betrag den Saldo („Ihr Guthaben 200,00“); die Kosten stehen daneben in der Abrechnung
  betraege: [{ steuersatz: "19", netto: "168.07", steuer: "31.93" }],
  brutto: "200.00",
  kategorie: "sonstiges",
  hinweis: null,
};

/** Der Betrag, den der Beleg trägt: die Summe seiner Betragszeilen */
const betrag = (felder: ReturnType<typeof toFields>): string => formatEuro(felder.amounts.reduce((summe, a) => summe + a.net + a.tax, 0));

describe("Abrechnung über einen Zeitraum: der Beleg trägt die Differenz mit Vorzeichen (#3005)", () => {
  it("ein Guthaben ist eine Gutschrift über den negativen Betrag, nicht der Aufwand", () => {
    // Aufwand 1.900,00 € minus Zahlungen 2.100,00 € = Guthaben 200,00 €
    const felder = toFields({
      ...base,
      abrechnung: { aufwand: "1900.00", zahlungen: ["2100.00"], saldo: "200.00" },
    });
    expect(betrag(felder)).toBe("-200,00\u00a0€");
    expect(felder.statedGross).toBe(-20_000);
    expect(felder.amounts).toEqual([{ taxRate: 1900, net: -16_807, tax: -3_193 }]);
    // Die Kosten stehen nirgends als Betrag, sonst zählten die Abschläge doppelt
    expect(betrag(felder)).not.toBe("1.900,00\u00a0€");
    // Der Hinweis nennt den Rechenweg; ein Vorschlag für den Differenzbeleg entsteht daneben nicht
    expect(felder.warnings).toEqual([
      "Abrechnung: 1.900,00\u00a0€ Aufwand und 2.100,00\u00a0€ Zahlungen ergeben ein Guthaben von 200,00\u00a0€ — der Beleg trägt nur die Differenz von -200,00\u00a0€; Vorauszahlungen sind schon gebucht",
    ]);
  });

  it("eine Nachzahlung ist ein Beleg über den positiven Betrag", () => {
    // Aufwand 1.900,00 € minus Zahlungen 1.700,00 € = Nachzahlung 200,00 €
    const felder = toFields({
      ...base,
      abrechnung: { aufwand: "1900.00", zahlungen: ["1700.00"], saldo: "200.00" },
    });
    expect(betrag(felder)).toBe("200,00\u00a0€");
    expect(felder.statedGross).toBe(20_000);
    expect(felder.amounts).toEqual([{ taxRate: 1900, net: 16_807, tax: 3_193 }]);
    expect(felder.warnings).toEqual([
      "Abrechnung: 1.900,00\u00a0€ Aufwand und 1.700,00\u00a0€ Zahlungen ergeben eine Nachzahlung von 200,00\u00a0€ — der Beleg trägt nur die Differenz von 200,00\u00a0€; Vorauszahlungen sind schon gebucht",
    ]);
  });

  it("ohne Zahlungen bleibt es bei den Kosten, und der Hinweis zur Differenz bleibt aus", () => {
    // Reine Kostenabrechnung: der Sonderfall, den die alte Fassung verallgemeinert hat
    const felder = toFields({
      ...base,
      betraege: [{ steuersatz: "19", netto: "1596.64", steuer: "303.36" }],
      brutto: "1900.00",
      abrechnung: { aufwand: "1900.00", zahlungen: [], saldo: null },
    });
    expect(betrag(felder)).toBe("1.900,00\u00a0€");
    expect(felder.statedGross).toBe(190_000);
    expect(felder.warnings).toEqual([]);
  });

  it("ein Storno dreht beide Vorzeichen, der Saldo bleibt in sich stimmig", () => {
    // Dieselbe Abrechnung als Storno: die Zeilen stehen negativ auf dem Beleg, der Beleg ist eine Gutschrift
    const storno = toFields({
      ...base,
      istGutschrift: true,
      betraege: [{ steuersatz: "19", netto: "-168.07", steuer: "-31.93", vorzeichen: "minus" }],
      brutto: "-200.00",
      abrechnung: { aufwand: "-1900.00", zahlungen: ["-2100.00"], saldo: "-200.00" },
    });
    // Aus dem Guthaben von -200,00 € wird die Nachzahlung von +200,00 €
    expect(betrag(storno)).toBe("200,00\u00a0€");
    expect(storno.statedGross).toBe(20_000);
    expect(storno.amounts).toEqual([{ taxRate: 1900, net: 16_807, tax: 3_193 }]);
    expect(storno.warnings).toEqual([
      "Abrechnung: 1.900,00\u00a0€ Aufwand und 2.100,00\u00a0€ Zahlungen ergeben ein Guthaben von 200,00\u00a0€ — der Beleg trägt nur die Differenz von 200,00\u00a0€; Vorauszahlungen sind schon gebucht",
    ]);
    // Und zurück: derselbe Beleg ohne Storno trägt den negativen Betrag
    const original = toFields({ ...base, abrechnung: { aufwand: "1900.00", zahlungen: ["2100.00"], saldo: "200.00" } });
    expect(betrag(original)).toBe("-200,00\u00a0€");
  });

  it("geht der Saldo nicht auf, bleibt die Auslesung stehen und der Hinweis nennt den Widerspruch", () => {
    const felder = toFields({
      ...base,
      abrechnung: { aufwand: "1900.00", zahlungen: ["1700.00"], saldo: "150.00" },
    });
    expect(betrag(felder)).toBe("200,00\u00a0€");
    expect(felder.warnings).toEqual([
      "Abrechnung: 1.900,00\u00a0€ Aufwand und 1.700,00\u00a0€ Zahlungen ergeben nicht den Saldo von 150,00\u00a0€ — bitte den Betrag prüfen",
    ]);
  });

  it("ohne Aufwand wird nicht gerechnet: der Saldo allein sagt nicht, was der Beleg trägt", () => {
    const felder = toFields({
      ...base,
      abrechnung: { aufwand: null, zahlungen: ["2100.00"], saldo: "200.00" },
    });
    expect(betrag(felder)).toBe("200,00\u00a0€");
    expect(felder.warnings).toEqual([]);
  });

  it("die Anweisung lässt das Modell die drei Zeilen vortragen statt zwischen ihnen zu entscheiden", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("trage die Zeilen in abrechnung ein");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Als betraege und als brutto nimm bei einer solchen Abrechnung den Saldo, nicht die Kosten");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Die Kosten stehen nur in abrechnung, sonst zählen die Abschläge doppelt");
  });
});
