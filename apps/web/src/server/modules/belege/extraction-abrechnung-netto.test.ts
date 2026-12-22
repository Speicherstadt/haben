import { describe, expect, it } from "vitest";
import { abrechnungBetraege, type AbrechnungMerker } from "./extraction-abrechnung.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";
import { steuerbehandlungVorschlag } from "./extraction-steuerbehandlung.ts";

/*
 * Abrechnung über einen Zeitraum nach § 13b und beim Erwerb: Kosten, Zahlungen und Saldo sind netto, die Steuer kommt darauf
 * (§ 13b: UStAE 13b.13 Abs. 1, Erwerb: § 10 Abs. 1 UStG). Erwartete Werte von Hand gerechnet, alle Beträge erfunden.
 */

const merker = (aufwand: number, betrag: number): AbrechnungMerker => ({
  ...{ aufwand, zahlungen: aufwand === betrag ? [] : [aufwand - betrag], saldo: betrag, kostensumme: aufwand, betrag },
});
/** Nichts vorausgezahlt, der Betrag geht zurück */
const storno = (aufwand: number): AbrechnungMerker => ({ ...merker(aufwand, aufwand), saldo: -aufwand, betrag: -aufwand });
const teilen = (kosten: readonly (readonly [taxRate: number, net: number, tax: number])[], m: AbrechnungMerker) =>
  abrechnungBetraege(
    kosten.map(([taxRate, net, tax]) => ({ taxRate, net, tax })),
    m,
    true,
  )?.map(({ taxRate, net, tax }) => [taxRate, net, tax]) ?? null;

describe("abrechnungBetraege mit Nettobeträgen", () => {
  it.each<[string, Parameters<typeof teilen>[0], AbrechnungMerker, number[][] | null]>([
    ["eine Zeile ist die Differenz selbst", [[1900, 11_544, 2_193]], merker(11_544, 11_544), [[1900, 11_544, 2_193]]],
    ["eine Zeile mit dem alten Betrag", [[1900, 9_701, 1_843]], merker(11_544, 11_544), [[1900, 11_544, 2_193]]],
    [
      "Steuer der Positionen zählt nicht zum Aufwand",
      [
        [1900, 900_000, 171_000],
        [1900, 50_000, 9_500],
      ],
      merker(950_000, 450_000),
      [[1900, 450_000, 85_500]],
    ],
    ["Guthaben", [[1900, 10_000, 1_900]], merker(10_000, -5_000), [[1900, -5_000, -950]]],
    // 300,00 € zu 19 %, 100,00 € zu 7 %, 200,01 € Rest: 150,01 € und 50,00 €
    [
      "zwei Sätze im Verhältnis der Kosten",
      [
        [1900, 30_000, 5_700],
        [700, 10_000, 700],
      ],
      merker(40_000, 20_001),
      [
        [1900, 15_001, 2_850],
        [700, 5_000, 350],
      ],
    ],
    [
      "ein Satz im Minus ohne Vorauszahlung",
      [
        [1900, 10_000, 1_900],
        [700, -2_000, -140],
      ],
      merker(8_000, 8_000),
      [
        [1900, 10_000, 1_900],
        [700, -2_000, -140],
      ],
    ],
    [
      "ein Satz im Minus mit Vorauszahlung: kein Verhältnis",
      [
        [1900, 10_000, 1_900],
        [700, -2_000, -140],
      ],
      merker(8_000, 5_000),
      null,
    ],
    [
      "Storno ohne Minus an den Zeilen",
      [
        [1900, 10_000, 1_900],
        [700, -2_000, -140],
      ],
      storno(8_000),
      [
        [1900, -10_000, -1_900],
        [700, 2_000, 140],
      ],
    ],
    // Netto rundet nichts: Auch bei 0,20 € sagt das Vorzeichen, dass es ein Storno ist. 7 % von 99,80 € sind 6,99 €
    [
      "Storno ohne Minus an den Zeilen, die Sätze heben sich fast auf",
      [
        [1900, 10_000, 1_900],
        [700, -9_980, -699],
      ],
      storno(20),
      [
        [1900, -10_000, -1_900],
        [700, 9_980, 699],
      ],
    ],
    [
      "die Sätze heben sich ganz auf",
      [
        [1900, 10_000, 1_900],
        [700, -10_000, -700],
      ],
      merker(0, 0),
      [
        [1900, 10_000, 1_900],
        [700, -10_000, -700],
      ],
    ],
    [
      "die Sätze heben sich ganz auf, mit Vorauszahlung: kein Verhältnis",
      [
        [1900, 10_000, 1_900],
        [700, -10_000, -700],
      ],
      merker(0, -5_000),
      null,
    ],
  ])("%s", (_, kosten, m, erwartet) => {
    expect(teilen(kosten, m)).toEqual(erwartet);
  });
});

describe("Auslesung einer Abrechnung ohne Umsatzsteuer", () => {
  /** Der Beleg nennt 0,00 € Steuer; das Modell liest den Satz einmal als 0 %, einmal als 19 % */
  const antwort = (satz: "0" | "19", mehr: Partial<Extraction> = {}): Extraction => ({
    ...{ lieferant: "Example Cloud Ltd", lieferantUstId: "IE1234567T", empfaenger: null, empfaengerUstId: null, rechnungsnummer: "VA-1" },
    ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "fremdleistung" as const, hinweis: null },
    ...{ betraege: [{ steuersatz: satz, netto: "115.44", steuer: "0.00", vorzeichen: "plus" }], brutto: "115.44", reverseCharge: "eu" as const },
    positionen: ["100.00", "15.44"].map((netto, i) => ({ beschreibung: `Posten ${i + 1}`, steuersatz: satz, netto })),
    abrechnung: { aufwand: "115.44", zahlungen: [], saldo: "115.44" },
    ...mehr,
  });

  it.each(["0", "19"] as const)("Steuersatz als %s %% gelesen: Betrag, Kosten und Kostenzeilen bleiben netto", (satz) => {
    const felder = toFields(antwort(satz));
    expect(felder.reverseCharge).toBe("eu");
    expect(felder.amounts).toEqual([{ taxRate: Number(satz) * 100, net: 11_544, tax: 0 }]);
    expect(felder.abrechnung).toMatchObject({ kostensumme: 11_544, betrag: 11_544 });
    expect(felder.positionen).toHaveLength(2);
    expect(felder.warnings).toEqual([]);
  });

  it("weist der Beleg Steuer aus, bleibt der Betrag brutto", () => {
    const felder = toFields(antwort("19", { betraege: [{ steuersatz: "19", netto: "97.01", steuer: "18.43", vorzeichen: "plus" }], positionen: null }));
    expect(felder.reverseCharge).toBeNull();
    expect(felder.amounts).toEqual([{ taxRate: 1900, net: 9_701, tax: 1_843 }]);
  });
});

describe("Vorschlag für § 13b und Erwerb", () => {
  const ohne = [{ tax: 0 }];
  it.each([
    ["EU-Leistung aus Irland", "eu", ohne, "IE1234567T", "eu"],
    ["EU-Leistung mit deutscher USt-IdNr.", "eu", ohne, "DE123456789", null],
    ["Bauleistung aus Deutschland", "bau", ohne, "DE123456789", "bau"],
    ["Bauleistung ohne USt-IdNr.", "bau", ohne, "", "bau"],
    ["Bauleistung aus Irland", "bau", ohne, "IE1234567T", null],
    ["Beleg mit Steuer", "eu", [{ tax: 1 }], "IE1234567T", null],
    ["nichts gelesen", null, ohne, "IE1234567T", null],
  ])("%s", (_, gelesen, betraege, ustId, erwartet) => {
    expect(steuerbehandlungVorschlag(gelesen, betraege, ustId)).toBe(erwartet);
  });
});
