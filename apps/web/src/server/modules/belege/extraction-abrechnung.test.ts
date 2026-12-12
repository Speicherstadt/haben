import { z } from "zod";
import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS, extractionSchema, toFields, type Extraction } from "./extraction-schema.ts";

/*
 * #3005: Guthaben und Restbetrag statt der Kosten.
 *
 * Eine Abrechnung über einen Zeitraum nennt drei Arten von Zahlen: den Aufwand („Ihr Anteil für den Abrechnungszeitraum“,
 * „Ihre Gesamtkosten“, „Abrechnungsbetrag“), die darauf geleisteten Vorauszahlungen oder Abschläge und daraus den Saldo
 * („Ihr Guthaben“, „Ihre Nachzahlung“, „noch zu zahlender Betrag“). Gebucht wird der Aufwand; der Saldo ist die Zahlung,
 * die nach Abzug des schon Gezahlten übrig bleibt. Die Auslesung nahm den Saldo, weil er die auffälligste Summe unter den
 * Zahlen ist.
 *
 * Entschieden wird das an der Zeile des Dokuments, nicht pauschal gegen ein Guthaben: Ein Beleg, der die Gesamtkosten
 * nennt und daneben ein Guthaben, wird weiter mit den Gesamtkosten gelesen (Gegenprobe unten). Alle Beträge sind erfunden.
 */

const grundlage: Extraction = {
  lieferant: "Anbieter GmbH",
  lieferantUstId: null,
  lieferantIban: null,
  lieferantIbanFundstelle: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "A-1",
  belegdatum: "2026-11-21",
  leistungVon: null,
  leistungBis: null,
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: false,
  betraege: [],
  brutto: null,
  positionen: null,
  kategorie: "sonstiges",
  reverseCharge: null,
  hinweis: null,
  keinBeleg: false,
};

/** Betriebskostenabrechnung: Anteil 1.900,00 €, Vorauszahlungen 1.200,00 + 900,00, Guthaben 200,00 € */
const betriebskosten: Extraction = {
  ...grundlage,
  betraege: [{ steuersatz: "0", netto: "200.00", steuer: "0.00", vorzeichen: "plus" }],
  brutto: "200.00",
  abrechnung: { aufwand: "1900.00", zahlungen: ["1200.00", "900.00"], saldo: "200.00" },
};

/** Strom-Schlussrechnung: Abrechnungsbetrag 260,00 € brutto, Abschläge 240,00 €, noch zu zahlen 20,00 € */
const strom: Extraction = {
  ...grundlage,
  betraege: [{ steuersatz: "19", netto: "16.81", steuer: "3.19", vorzeichen: "plus" }],
  brutto: "20.00",
  abrechnung: { aufwand: "260.00", zahlungen: ["240.00"], saldo: "20.00" },
};

/** Wasser-Jahresabrechnung: Gesamtkosten 300,00 €, gezahlt 320,00 €, Guthaben 20,00 € */
const wasser: Extraction = {
  ...grundlage,
  betraege: [
    { steuersatz: "7", netto: "140.19", steuer: "9.81", vorzeichen: "plus" },
    { steuersatz: "19", netto: "126.05", steuer: "23.95", vorzeichen: "plus" },
  ],
  // Gelesen wurde das Guthaben; die Beträge tragen trotzdem die Kosten
  brutto: "20.00",
  abrechnung: { aufwand: "300.00", zahlungen: ["320.00"], saldo: "20.00" },
};

const summe = (fields: ReturnType<typeof toFields>) => fields.amounts.reduce((s, a) => s + a.net + a.tax, 0);

describe("Abrechnung mit Vorauszahlungen (#3005)", () => {
  it("nimmt die Kosten des Zeitraums statt des Guthabens", () => {
    const fields = toFields(betriebskosten);
    // 1.900,00 €, nicht 200,00 €
    expect(fields.amounts).toEqual([{ taxRate: 0, net: 190_000, tax: 0 }]);
    expect(fields.statedGross).toBe(190_000);
    expect(summe(fields)).toBe(190_000);
    const hinweis = fields.warnings.find((w) => w.startsWith("Abrechnung:"));
    expect(hinweis).toContain("Aufwand von 1.900,00");
    expect(hinweis).toContain("Saldo von 200,00");
    // Der Hinweis aus der Summenprüfung bleibt aus: Beträge und Gesamt laut Beleg stimmen
    expect(fields.warnings).not.toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("nimmt bei der Schlussrechnung den Abrechnungsbetrag, nicht den Rest nach den Abschlägen", () => {
    const fields = toFields(strom);
    // 260,00 € brutto zu 19 %: 218,49 € netto und 41,51 € Steuer
    expect(fields.amounts).toEqual([{ taxRate: 1900, net: 21_849, tax: 4_151 }]);
    expect(fields.statedGross).toBe(26_000);
    expect(summe(fields)).toBe(26_000);
    expect(fields.warnings).not.toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("lässt die Beträge stehen, wenn die Auslesung die Kosten schon getroffen hat (Gegenprobe)", () => {
    // Nur das Gesamt laut Beleg war der Saldo; die Beträge tragen die Kosten und bleiben Zeile für Zeile.
    const fields = toFields(wasser);
    expect(fields.amounts).toEqual([
      { taxRate: 700, net: 14_019, tax: 981 },
      { taxRate: 1900, net: 12_605, tax: 2_395 },
    ]);
    expect(summe(fields)).toBe(30_000);
    // Gesamt laut Beleg wird zur Kostensumme; die Beträge selbst bleiben unangetastet
    expect(fields.statedGross).toBe(30_000);
    const hinweis = fields.warnings.find((w) => w.startsWith("Abrechnung:"));
    expect(hinweis).toContain("Saldo von 20,00");
    expect(hinweis).not.toContain("die Beträge tragen den Saldo");
  });

  it("rät nicht, wenn der Rechenweg des Belegs nicht aufgeht", () => {
    // 1.900,00 − 1.200,00 ergibt 700,00, nicht das Guthaben von 200,00: Dann ist eine der Zeilen falsch gelesen,
    // und der Saldo bleibt stehen, bis ein Mensch ihn prüft.
    const schief: Extraction = { ...betriebskosten, abrechnung: { aufwand: "1900.00", zahlungen: ["1200.00"], saldo: "200.00" } };
    const fields = toFields(schief);
    expect(fields.amounts).toEqual([{ taxRate: 0, net: 20_000, tax: 0 }]);
    expect(fields.statedGross).toBe(20_000);
    expect(fields.warnings.some((w) => w.startsWith("Abrechnung:") && w.includes("ergeben nicht den Saldo"))).toBe(true);
  });

  it("nimmt den Aufwand nicht, wenn die Auslesung ihn selbst schon getroffen hat", () => {
    const richtig: Extraction = {
      ...betriebskosten,
      betraege: [{ steuersatz: "0", netto: "1900.00", steuer: "0.00", vorzeichen: "plus" }],
      brutto: "1900.00",
    };
    const fields = toFields(richtig);
    expect(fields.amounts).toEqual([{ taxRate: 0, net: 190_000, tax: 0 }]);
    expect(fields.statedGross).toBe(190_000);
    // Kein Hinweis: Es gibt nichts zu berichtigen
    expect(fields.warnings.filter((w) => w.startsWith("Abrechnung:"))).toEqual([]);
  });

  it("bleibt bei einem Beleg ohne Abrechnung unverändert", () => {
    const rechnung: Extraction = { ...grundlage, betraege: [{ steuersatz: "19", netto: "100.00", steuer: "19.00" }], brutto: "119.00" };
    // Ältere Antworten kennen das Feld nicht; sie gelten als null und laufen wie bisher
    expect(extractionSchema.parse(rechnung).abrechnung).toBeNull();
    const fields = toFields(rechnung);
    expect(fields.amounts).toEqual([{ taxRate: 1900, net: 10_000, tax: 1_900 }]);
    expect(fields.statedGross).toBe(11_900);
  });

  it("nimmt den Saldo nicht, wenn der Beleg keinen Aufwand nennt", () => {
    // Ein Dokument, das nur das Guthaben druckt, ist keine Abrechnung über einen Zeitraum: Ohne Aufwand gibt es nichts,
    // wogegen der Saldo zu prüfen wäre.
    const nurSaldo: Extraction = { ...strom, abrechnung: { aufwand: null, zahlungen: null, saldo: "20.00" } };
    const fields = toFields(nurSaldo);
    expect(fields.statedGross).toBe(2_000);
    expect(fields.warnings.filter((w) => w.startsWith("Abrechnung:"))).toEqual([]);
  });

  it("rechnet mehrere Steuersätze nicht um, sondern meldet den Saldo in den Beträgen", () => {
    // Zwei Sätze lassen sich aus einem Bruttobetrag nicht zurückrechnen; die Beträge bleiben, das Gesamt laut Beleg
    // und der Hinweis sagen, was zu prüfen ist.
    const gemischt: Extraction = {
      ...strom,
      betraege: [
        { steuersatz: "19", netto: "10.00", steuer: "1.90", vorzeichen: "plus" },
        { steuersatz: "7", netto: "7.57", steuer: "0.53", vorzeichen: "plus" },
      ],
      brutto: "20.00",
    };
    const fields = toFields(gemischt);
    expect(fields.amounts).toEqual([
      { taxRate: 1900, net: 1_000, tax: 190 },
      { taxRate: 700, net: 757, tax: 53 },
    ]);
    expect(fields.statedGross).toBe(26_000);
    const hinweis = fields.warnings.find((w) => w.startsWith("Abrechnung:"));
    expect(hinweis).toContain("die Beträge tragen den Saldo");
    expect(hinweis).toContain("Kosten von 260,00");
  });

  it("gibt dem Aufwand das Vorzeichen des Belegs", () => {
    // Eine Gutschrift über eine Abrechnung: Der Aufwand wird erstattet, also negativ gebucht.
    const gutschrift: Extraction = { ...betriebskosten, istGutschrift: true };
    const fields = toFields(gutschrift);
    expect(fields.amounts).toEqual([{ taxRate: 0, net: -190_000, tax: 0 }]);
    expect(fields.statedGross).toBe(-190_000);
    expect(fields.warnings).not.toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("nimmt den Aufwand auch, wenn die Zeilen der Gutschrift mit vorzeichen: minus gelesen sind", () => {
    // Die Anweisung sagt dem Modell, die Zeilen einer Gutschrift mit `vorzeichen: minus` zu liefern. Saldo und Aufwand
    // sind ohne Richtung gelesen: Verglichen mit dem vorzeichenbehafteten Betrag passt dann nichts, die Saldo-Zeile
    // (200,00 EUR) bliebe stehen und der Hinweis zur abweichenden Summe käme obendrauf.
    const gutschrift: Extraction = {
      ...betriebskosten,
      betraege: [{ steuersatz: "0", netto: "200.00", steuer: "0.00", vorzeichen: "minus" }],
      istGutschrift: true,
    };
    const fields = toFields(gutschrift);
    expect(fields.amounts).toEqual([{ taxRate: 0, net: -190_000, tax: 0 }]);
    expect(fields.statedGross).toBe(-190_000);
    // Ein Hinweis, nicht zwei: Der Abrechnungshinweis sagt, was gilt; die Summenprüfung schweigt, weil Beträge und
    // Gesamt laut Beleg zusammenpassen.
    expect(fields.warnings.filter((w) => w.startsWith("Abrechnung:"))).toHaveLength(1);
    expect(fields.warnings).not.toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
    expect(fields.warnings).not.toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("trägt die Regel in der Anweisung und an den Feldern", () => {
    // Ohne den Satz in der Anweisung liest das Modell weiter den Saldo: Der Code kann nur berichtigen, was die Antwort
    // mitbringt. Die Beschreibung von brutto sagt dasselbe am Feld.
    expect(EXTRACTION_INSTRUCTIONS).toContain("dann ist der Gesamtbetrag die Kostenzeile: der Aufwand des Zeitraums, nicht der Saldo");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Die Vorauszahlungen sind Zahlungen und keine Betragszeile");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Nennt der Beleg nur den Saldo und keine Kostenzeile, gilt der Saldo als Gesamtbetrag");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Trage die drei Zeilen in abrechnung ein");
    expect(extractionSchema.shape.brutto.description).toContain("nicht der Saldo");
    expect(extractionSchema.shape.abrechnung.description).toContain("Vorauszahlungen");
  });

  it("führt abrechnung im JSON-Schema als Feld mit allen Schlüsseln (OpenAI strict: true)", () => {
    // `strict: true` verlangt jeden Schlüssel aus `properties` in `required`; ältere Antworten ohne das Feld gelten
    // über den Vorgabewert null und werden nicht abgewiesen.
    const openai = z.toJSONSchema(extractionSchema) as unknown as {
      properties: { abrechnung: { anyOf?: { properties?: Record<string, unknown>; required?: string[] }[] } };
    };
    const objekt = openai.properties.abrechnung.anyOf?.find((teil) => teil.properties !== undefined);
    expect(Object.keys(objekt?.properties ?? {})).toEqual(["aufwand", "zahlungen", "saldo"]);
    expect(objekt?.required).toEqual(expect.arrayContaining(["aufwand", "zahlungen", "saldo"]));
  });
});
