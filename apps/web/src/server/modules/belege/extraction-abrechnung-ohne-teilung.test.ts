import { taxOf } from "@haben/core";
import { describe, expect, it } from "vitest";
import { abrechnungBetraege, abrechnungLesen, type AbrechnungMerker } from "./extraction-abrechnung.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Abrechnung über einen Zeitraum, bei der es nichts zu teilen gibt (Kosten und Differenz gleich bis auf die Rundung) oder
 * kein Verhältnis der Kosten (#3005). Erwartete Werte von Hand gerechnet, alle Beträge erfunden.
 */

type Kosten = readonly (readonly [taxRate: number, net: number])[];

/** Wie das Speichern: die Steuer jeder Kostenposition aus ihrem Netto (`positionenDerAbrechnung`) */
const teilen = (positionen: Kosten, merker: AbrechnungMerker) =>
  abrechnungBetraege(
    positionen.map(([taxRate, net]) => ({ taxRate, net, tax: taxOf(net, taxRate) })),
    merker,
  )?.map(({ taxRate, net, tax }) => [taxRate, net, tax]) ?? null;

const ohneZahlung = (betrag: number): AbrechnungMerker => ({ aufwand: betrag, zahlungen: [], saldo: betrag, kostensumme: betrag, betrag });

describe("Abrechnung ohne Vorauszahlung: jeder Satz trägt die Steuer seines Nettos", () => {
  // 20,00 € und 100,00 € auf je drei Positionen; je Position gerundet fehlt bei 7 % ein Cent Steuer
  const zwanzig: Kosten = [
    [1900, -667],
    [1900, -667],
    [1900, -666],
  ];
  const hundert: Kosten = [
    [700, 3_333],
    [700, 3_333],
    [700, 3_334],
  ];
  // 19 % auf −20,00 € = −3,80 €, 7 % auf 100,00 € = 7,00 €, zusammen 83,20 €
  const erwartet = [
    [1900, -2_000, -380],
    [700, 10_000, 700],
  ];

  it.each([
    ["beide Sätze", [...zwanzig, ...hundert]],
    ["nur der kleinere Satz", [...zwanzig, [700, 10_000]]],
  ] as [string, Kosten][])("ein Satz im Minus, %s auf mehreren Positionen", (_, positionen) => {
    expect(teilen(positionen, ohneZahlung(8_320))).toEqual(erwartet);
  });

  it("viele kleine Gutschriften verschieben keine Steuer auf den anderen Satz", () => {
    // Zehnmal −1,03 €: 19 % auf −10,30 € = −1,96 €; je Position gerundet wären es −2,00 €. Kosten 107,00 € − 12,26 € = 94,74 €
    const positionen: Kosten = [...Array.from({ length: 10 }, () => [1900, -103] as const), [700, 10_000]];
    expect(teilen(positionen, ohneZahlung(9_474))).toEqual([
      [1900, -1_030, -196],
      [700, 10_000, 700],
    ]);
  });

  it("auch ohne Minus-Position verschiebt ein Rundungscent keine Vorsteuer zwischen den Sätzen", () => {
    // 19 %: 100,00 € + 19,00 €, 7 %: 100,00 € + 7,00 €, zusammen 226,00 €. Neu verteilt wären es 18,04 € und 7,39 €
    const positionen: Kosten = [
      [1900, 3_333],
      [1900, 3_333],
      [1900, 3_334],
      [700, 10_000],
    ];
    expect(teilen(positionen, ohneZahlung(22_600))).toEqual([
      [1900, 10_000, 1_900],
      [700, 10_000, 700],
    ]);
  });

  it("rundet der Beleg je Zeile und sind keine Zeilen gelesen, verschiebt ein Rest bis 50 Cent nichts auf den anderen Satz", () => {
    // 100,00 € zu 19 % und 100,00 € zu 7 % ergeben 226,00 €. Zwei Positionen und zwei Sätze runden zusammen höchstens 2 Cent:
    // So viel zählt zur Steuer, der Rest zum Netto. Fehlte eine Position über 0,50 €, stünden sonst 19,50 € Vorsteuer auf 100,00 €
    // (abziehbar ist nur die geschuldete Steuer, § 15 Abs. 1 Satz 1 Nr. 1 UStG)
    const positionen: Kosten = [
      [1900, 10_000],
      [700, 10_000],
    ];
    const mitRest = (netto: number, steuer: number) => [
      [1900, 10_000 + netto, 1_900 + steuer],
      [700, 10_000, 700],
    ];
    expect(teilen(positionen, ohneZahlung(22_602))).toEqual(mitRest(0, 2));
    expect(teilen(positionen, ohneZahlung(22_603))).toEqual(mitRest(1, 2));
    expect(teilen(positionen, { ...ohneZahlung(22_603), zahlungen: [0] })).toEqual(mitRest(1, 2));
    expect(teilen(positionen, ohneZahlung(22_650))).toEqual(mitRest(48, 2));
    expect(teilen(positionen, ohneZahlung(22_550))).toEqual(mitRest(-48, -2));
    // Als Storno dasselbe mit Minus
    expect(teilen(positionen, ohneZahlung(-22_650))).toEqual(mitRest(48, 2).map(([satz = 0, netto = 0, steuer = 0]) => [satz, -netto, -steuer]));
    // Darüber gilt der Rest nicht mehr als Rundung: 226,51 € fallen nach 100 : 100 (113,25 € und 113,26 €)
    expect(teilen(positionen, ohneZahlung(22_651))).toEqual([
      [1900, 9_517, 1_808],
      [700, 10_585, 741],
    ]);
    // Sind 3 Cent gezahlt, sind sie keine Rundung: 225,97 € nach 100 : 100
    expect(teilen(positionen, { ...ohneZahlung(22_600), zahlungen: [3], saldo: 22_597, betrag: 22_597 })).toEqual([
      [1900, 9_494, 1_804],
      [700, 10_560, 739],
    ]);
  });

  it("auch an einer Gutschrift als größtem Satz zählt nur die Rundung zur Steuer", () => {
    // 19 %: −119,00 €, 7 %: 53,50 €, zusammen −65,50 €; der Beleg nennt 65,00 € Guthaben
    const positionen: Kosten = [
      [1900, -10_000],
      [700, 5_000],
    ];
    expect(teilen(positionen, { ...ohneZahlung(-6_500), aufwand: 6_500, kostensumme: 6_500 })).toEqual([
      [1900, -9_952, -1_898],
      [700, 5_000, 350],
    ]);
  });

  it("den Rundungscent trägt der größte Satz mit Steuer, nie einer zu 0 %", () => {
    // 19 %: 100,00 € + 19,00 €, 0 %: −500,00 €; der Beleg nennt 381,01 € Guthaben statt 381,00 €
    const positionen: Kosten = [
      [0, -50_000],
      [1900, 10_000],
    ];
    expect(teilen(positionen, { ...ohneZahlung(-38_101), aufwand: 38_100, kostensumme: 38_100 })).toEqual([
      [0, -50_000, 0],
      [1900, 10_000, 1_899],
    ]);
  });

  it("ein aufgehobener Satz wird bei gedrehter Richtung nicht zu −0", () => {
    const zeilen = teilen([[0, 1_000], [0, -1_000], ...zwanzig, [700, 10_000]], ohneZahlung(-8_320));
    // `toEqual` unterscheidet 0 und −0
    expect(zeilen).toEqual([
      [0, 0, 0],
      [1900, 2_000, 380],
      [700, -10_000, -700],
    ]);
  });

  it.each([
    // 119,00 € − 111,22 € − 7,79 € = −0,01 €; den Rest trägt 7 % als größter Satz mit Steuer
    ["−0,01 € gegen 0,02 €", [700, -11_122], 2, [10_000, 1_900], [-11_121, -777]],
    ["−0,01 € gegen 0,01 €", [700, -11_122], 1, [10_000, 1_900], [-11_122, -777]],
    ["0,00 € gegen 0,10 €", [0, -11_900], 10, [10_008, 1_902], [-11_900, 0]],
    ["0,00 € gegen −0,10 €", [0, -11_900], -10, [9_992, 1_898], [-11_900, 0]],
  ] as [string, [number, number], number, number[], number[]][])(
    "heben sich zwei Sätze fast auf, dreht ein Rundungscent keine Vorzeichen um: %s",
    (_, [satz, netto], betrag, neunzehn, anderer) => {
      const positionen: Kosten = [
        [1900, 10_000],
        [satz, netto],
      ];
      expect(teilen(positionen, ohneZahlung(betrag))).toEqual([
        [1900, ...neunzehn],
        [satz, ...anderer],
      ]);
    },
  );

  it("auch die Auslesung dreht gedruckte Beträge nicht um, wenn sich die Sätze bis auf einen Cent aufheben", () => {
    const amounts = [
      { taxRate: 1900, net: 10_000, tax: 1_900 },
      { taxRate: 700, net: -11_122, tax: -779 },
    ];
    const gelesen = abrechnungLesen({ aufwand: "0.01", zahlungen: [], saldo: "0.01" }, { amounts }, String, []);
    expect(gelesen?.amounts).toEqual([
      { taxRate: 1900, net: 10_000, tax: 1_900 },
      { taxRate: 700, net: -11_122, tax: -777 },
    ]);
  });

  it.each([
    ["auf den Cent", -21, -1],
    ["mit einem Rundungscent", -20, 0],
  ])("ein Storno über wenige Cent dreht weiter, wenn alle Sätze im Plus stehen: %s", (_, betrag, steuer) => {
    // 0,10 € + 0,02 € und 0,08 € + 0,01 €, zusammen 0,21 €
    const positionen: Kosten = [
      [1900, 10],
      [700, 8],
    ];
    expect(teilen(positionen, ohneZahlung(betrag))).toEqual([
      [1900, -10, -1 + steuer],
      [700, -8, -1],
    ]);
  });

  it("nur eine Rundung gilt als gleich: bei zwei Positionen 2 Cent, nicht 3 und erst recht keine Vorauszahlung", () => {
    const positionen: Kosten = [
      [1900, -2_000],
      [700, 10_000],
    ];
    const abweichend = (betrag: number) => teilen(positionen, { ...ohneZahlung(8_320), zahlungen: [8_320 - betrag], saldo: betrag, betrag });
    expect(abweichend(8_318)).toEqual([
      [1900, -2_000, -380],
      [700, 10_000, 698],
    ]);
    expect(abweichend(8_317)).toBeNull();
    // 5,00 € gezahlt: Zu welchem Satz sie gehören, sagt der Beleg nicht
    expect(abweichend(7_820)).toBeNull();
  });
});

describe("Auslesung mit offener Aufteilung", () => {
  /** Kosten 7 %: 100,00 € + 7,00 €, Gutschrift 19 %: −20,00 € − 3,80 €; zusammen 83,20 €, gezahlt 50,00 €, Nachzahlung 33,20 € */
  const antwort: Extraction = {
    lieferant: "Beispiel Hausverwaltung",
    lieferantUstId: null,
    empfaenger: null,
    empfaengerUstId: null,
    rechnungsnummer: "AW-2026-1",
    belegdatum: "2026-11-04",
    faelligAm: null,
    waehrung: "EUR",
    istGutschrift: false,
    betraege: [
      { steuersatz: "19", netto: "-20.00", steuer: "-3.80", vorzeichen: "minus" },
      { steuersatz: "7", netto: "100.00", steuer: "7.00", vorzeichen: "plus" },
    ],
    brutto: "33.20",
    positionen: null,
    abrechnung: { aufwand: "83.20", zahlungen: ["50.00"], saldo: "33.20" },
    kategorie: "miete",
    hinweis: null,
  };
  const kern = (abweichung: Partial<Extraction>) => {
    const felder = toFields({ ...antwort, ...abweichung });
    return [felder.amounts, felder.statedGross, felder.abrechnung];
  };

  it.each(["eu", "bau"] as const)("schlägt § 13b (%s) nicht vor, wenn der Beleg Umsatzsteuer ausweist (§ 14a Abs. 5 UStG)", (reverseCharge) => {
    expect(toFields({ ...antwort, reverseCharge }).reverseCharge).toBeNull();
  });

  it("Guthaben, Storno und Gutschrift-Haken: nur die Differenz mit der Richtung des Rechenwegs", () => {
    const guthaben = { aufwand: "83.20", zahlungen: ["100.00"], saldo: "16.80" };
    expect(kern({ abrechnung: guthaben, brutto: "16.80" })).toEqual([[], -1_680, null]);
    expect(kern({ abrechnung: guthaben, brutto: "16.80", istGutschrift: true })).toEqual([[], -1_680, null]);
    expect(kern({ istGutschrift: true })).toEqual([[], 3_320, null]);
    const storno: Partial<Extraction> = {
      betraege: [
        { steuersatz: "19", netto: "20.00", steuer: "3.80", vorzeichen: "plus" },
        { steuersatz: "7", netto: "-100.00", steuer: "-7.00", vorzeichen: "minus" },
      ],
      abrechnung: { aufwand: "-83.20", zahlungen: ["-50.00"], saldo: "-33.20" },
      brutto: "-33.20",
      istGutschrift: true,
    };
    expect(kern(storno)).toEqual([[], -3_320, null]);
  });

  it("sind die Betragszeilen weder Kosten noch Differenz, bleiben sie stehen wie gelesen", () => {
    const felder = toFields({ ...antwort, abrechnung: { aufwand: "90.00", zahlungen: ["50.00"], saldo: "40.00" }, brutto: "40.00" });
    expect(felder.amounts).toEqual([
      { taxRate: 1900, net: -2_000, tax: -380 },
      { taxRate: 700, net: 10_000, tax: 700 },
    ]);
    expect(felder.warnings).toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });
});
