import { z } from "zod";
import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS, extractionSchema, toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Versicherungsteuer in der KI-Auslesung (#4478): Sie ist keine Umsatzsteuer und damit keine Vorsteuer (§ 4 Nr. 10
 * Buchst. a, § 15 Abs. 1 Satz 1 Nr. 1 UStG); der Beitrag gehört mit ihr zu 0 % in den Aufwand. Die Anweisung verlangt das, der
 * Hinweis am Beleg fängt auf, was die KI trotzdem als Umsatzsteuer liest. Was das Modell antwortet, prüft kein Test.
 */

const basis: Extraction = {
  lieferant: "Musterversicherung AG",
  lieferantUstId: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: null,
  belegdatum: "2026-12-01",
  faelligAm: "2027-01-01",
  waehrung: "EUR",
  istGutschrift: false,
  betraege: [],
  brutto: null,
  kategorie: "versicherung",
  hinweis: null,
};

type Betrag = Extraction["betraege"][number];
const zeile = (steuersatz: string, netto: string, steuer: string, vorzeichen: Betrag["vorzeichen"] = "plus"): Betrag => ({
  steuersatz,
  netto,
  steuer,
  vorzeichen,
});
const position = (beschreibung: string, steuersatz: string, netto: string) => ({ beschreibung, steuersatz, netto });

/** Durch das gemeinsame Schema wie bei jedem Anbieter, dann in Belegfelder */
const felder = (extraction: Partial<Extraction>) => toFields(extractionSchema.parse({ ...basis, ...extraction }));

const ANLASS = "Weist der Beleg Versicherungsteuer aus, ist sie keine Vorsteuer";
const bruttoNull = (zeilen: string) => `${ANLASS}: Stell „Beträge“ auf „Brutto“, wähle den Satz 0 % und entferne in den Summen ${zeilen}`;
const ohneZeile = `${ANLASS}: Trag die Position mit dem Bruttobetrag zu 0 % ein`;
const zurVersicherung = (gelesen: { warnings: string[] }) => gelesen.warnings.filter((w) => w.includes("Versicherungsteuer"));

/** 1.000,00 € Beitrag und 19 % Versicherungsteuer, so gelesen wie im Issue */
const alsUmsatzsteuer: Partial<Extraction> = {
  betraege: [zeile("19", "1000.00", "190.00")],
  brutto: "1190.00",
  positionen: [position("Berufshaftpflichtversicherung", "19", "1000.00")],
};

describe("Hinweis am Beleg: Versicherungsteuer als Umsatzsteuer gelesen (#4478)", () => {
  it("19 % bei Kategorie „Versicherungen“: Hinweis, die Beträge bleiben wie gelesen", () => {
    const gelesen = felder(alsUmsatzsteuer);
    expect(gelesen.warnings).toEqual([bruttoNull("die Zeile zu 19\u00a0%")]);
    expect(gelesen.amounts).toEqual([{ taxRate: 1900, net: 100_000, tax: 19_000 }]);
    expect(gelesen.keinBeleg).toBe(false);
  });

  it("22 % einer Feuerversicherung", () => {
    const gelesen = felder({ betraege: [zeile("22", "500.00", "110.00")], brutto: "610.00" });
    expect(zurVersicherung(gelesen)).toEqual([bruttoNull("die Zeile zu 22\u00a0%")]);
  });

  it("mehrere Versicherungen mit 19 und 22 %: ein Hinweis nennt beide Sätze", () => {
    const gelesen = felder({ betraege: [zeile("19", "1000.00", "190.00"), zeile("22", "500.00", "110.00")], brutto: "1800.00" });
    expect(zurVersicherung(gelesen)).toEqual([bruttoNull("die Zeilen zu 19\u00a0% und 22\u00a0%")]);
  });

  it("nennt nur den Satz über 0 %, wenn der Beitrag zu 0 % daneben steht", () => {
    const gelesen = felder({ betraege: [zeile("0", "1190.00", "0.00"), zeile("19", "100.00", "19.00")], brutto: "1309.00" });
    expect(gelesen.warnings).toEqual([bruttoNull("die Zeile zu 19\u00a0%")]);
  });

  it("eine Beitragserstattung mit Minus", () => {
    const gelesen = felder({ istGutschrift: true, betraege: [zeile("19", "100.00", "19.00", "minus")], brutto: "119.00" });
    expect(gelesen.warnings).toEqual([bruttoNull("die Zeile zu 19\u00a0%")]);
  });

  // Ohne den Hinweis bliebe nur der Rat, den Satz am Beleg abzulesen, und dort stehen 19 % Versicherungsteuer
  it.each([
    ["Steuer ohne Satz", "", "1000.00", "190.00"],
    ["weder Satz noch Steuer lesbar", "", "1000.00", "?"],
    ["Netto zu 19 % nicht lesbar", "19", "1.000,00", "190.00"],
    ["Steuer zu 19 % nicht lesbar", "19", "1000.00", "?"],
    ["Netto zu 0 % nicht lesbar, Steuer schon", "0", "1.000,00", "190.00"],
  ])("%s: Der Betrag fehlt am Beleg, der Hinweis sagt, wie er hineinkommt", (_name, satz, netto, steuer) => {
    const gelesen = felder({ betraege: [zeile(satz, netto, steuer)], brutto: "1190.00" });
    expect(gelesen.amounts).toEqual([]);
    expect(zurVersicherung(gelesen)).toEqual([ohneZeile]);
  });

  it("Steuer zu 0 %: Sie bliebe stehen, also erst leeren", () => {
    const gelesen = felder({ betraege: [zeile("0", "1000.00", "190.00")], brutto: "1190.00" });
    expect(zurVersicherung(gelesen)).toEqual([`${ANLASS}: Leere in den Summen die Umsatzsteuer zu 0 % und tipp den Bruttobetrag der Position neu ein`]);
  });

  it("eine Beitragsabrechnung, bei der nur die Kostenzeilen 19 % tragen", () => {
    const gelesen = felder({
      abrechnung: { aufwand: "1190.00", zahlungen: ["1000.00"], saldo: "190.00" },
      betraege: [zeile("0", "190.00", "0.00")],
      brutto: "190.00",
      positionen: [position("Beitrag 2026", "19", "1000.00")],
    });
    expect(gelesen.positionen).toEqual([{ description: "Beitrag 2026", taxRate: 1900, net: 100_000 }]);
    expect(zurVersicherung(gelesen)).toEqual([bruttoNull("die Zeile zu 19\u00a0%")]);
  });
});

describe("Ohne Hinweis zur Versicherungsteuer (#4478)", () => {
  it("der Beitrag einschließlich Versicherungsteuer zu 0 %, wie ihn die Anweisung verlangt", () => {
    const gelesen = felder({
      betraege: [zeile("0", "1190.00", "0.00")],
      brutto: "1190.00",
      positionen: [position("Berufshaftpflichtversicherung", "0", "1190.00")],
    });
    expect(gelesen.amounts).toEqual([{ taxRate: 0, net: 119_000, tax: 0 }]);
    expect(gelesen.positionen).toEqual([{ description: "Berufshaftpflichtversicherung", taxRate: 0, net: 119_000 }]);
    expect(gelesen.statedGross).toBe(119_000);
    expect(gelesen.warnings).toEqual([]);
  });

  it("ein Beitrag zu 0 %, dessen Betrag nicht lesbar ist", () => {
    expect(zurVersicherung(felder({ betraege: [zeile("0", "1.190,00", "0.00")], brutto: "1190.00" }))).toEqual([]);
  });

  it("andere Kategorien bleiben, wie sie sind", () => {
    expect(felder({ ...alsUmsatzsteuer, kategorie: "beratung" }).warnings).toEqual([]);
  });

  // Dort lehnt das Buchen 0 % ab, und der Beleg weist keine Steuer aus: Das Modell liest den Satz nur daneben
  it("ein Vorschlag nach § 13b: Der Hinweis rät dort nicht zu 0 %", () => {
    const gelesen = felder({ reverseCharge: "eu", lieferantUstId: "ATU66123456", betraege: [zeile("19", "100.00", "0.00")], brutto: "100.00" });
    expect(gelesen.reverseCharge).toBe("eu");
    expect(zurVersicherung(gelesen)).toEqual([]);
  });
});

describe("Anweisung an die Auslesung: Versicherungsteuer (#4478)", () => {
  it("nur Umsatzsteuer zählt als Steuer; andere Abgaben gehören zum Betrag", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("Als Steuer zählt nur Umsatzsteuer (USt, Mehrwertsteuer, MwSt, VAT");
    expect(EXTRACTION_INSTRUCTIONS).toContain("Andere Steuern und Abgaben wie Versicherungsteuer oder Bettensteuer sind keine");
  });

  it("der Beitrag steht einschließlich Versicherungsteuer zu 0 %, in betraege und positionen", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("ist in betraege steuersatz 0, steuer 0.00 und netto der Beitrag einschließlich Versicherungsteuer");
    expect(EXTRACTION_INSTRUCTIONS).toContain("In positionen steht je Versicherung ebenso ihr Beitrag einschließlich Versicherungsteuer zu 0 %");
  });

  it("die Beschreibung von steuersatz sagt es auch, in betraege und positionen", () => {
    type Feld = { description?: string; items?: { properties: Record<string, Feld> }; anyOf?: Feld[] };
    const { betraege, positionen } = (z.toJSONSchema(extractionSchema) as unknown as { properties: Record<string, Feld> }).properties;
    const zeilen = [betraege, positionen?.anyOf?.find((variante) => variante.items)];
    expect(zeilen.map((feld) => feld?.items?.properties.steuersatz?.description)).toEqual([
      expect.stringContaining("Versicherungsteuer ist keine Umsatzsteuer"),
      expect.stringContaining("Versicherungsteuer ist keine Umsatzsteuer"),
    ]);
  });

  it("auch die Beschreibungen von kuenftigeForderung und abschlagszahlung nehmen die Beitragsrechnung aus", () => {
    const { kuenftigeForderung, abschlagszahlung } = extractionSchema.shape;
    expect(kuenftigeForderung.description).toContain("sonst false, auch bei der Beitragsrechnung einer Versicherung");
    expect(abschlagszahlung.description).toContain("oder die Beitragsrechnung einer Versicherung ist");
  });

  it("eine Beitragsrechnung bleibt ein Beleg, auch ohne Rechnungsnummer und für einen künftigen Zeitraum", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "Die Beitragsrechnung einer Versicherung ist ein Beleg, auch ohne Rechnungsnummer, ohne Umsatzsteuer und für einen künftigen Zeitraum: Setze keinBeleg, kuenftigeForderung und abschlagszahlung auf false",
    );
    expect(EXTRACTION_INSTRUCTIONS).toContain("Die Versicherungsscheinnummer gehört in vertragsnummer, nicht in rechnungsnummer");
  });
});
