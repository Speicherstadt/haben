import { flaecheIssues, verweisIssues } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { documentInputSchema } from "../../../server/modules/belege/beleg-schema.ts";
import type { DocumentFields } from "./-beleg-felder.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { aenderePositionen, type Basis, neuePosition, type SteuerLautBeleg } from "./-beleg-positionen.ts";
import { documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { basisWechseln } from "./-beleg-steuer-gehalten.ts";
import { abgeschickt, detail, erfasst, felder, HAELFTE, oeffne, stand, type Zeile } from "./-beleg-steuer-testhilfe.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// beleg-eingabe.ts rechnet ohne Datenbank, lädt über positionen.ts aber den Client
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

/** Netto und Steuer je Position, wie saveDocument sie speichert, und was die Vorschau dem Betrieb zeigt */
function ergebnis(...beleg: Parameters<typeof abgeschickt>) {
  const { eingabe, vorschau } = abgeschickt(...beleg);
  const input = documentInputSchema.parse(eingabe);
  const positionen = positionenDerEingabe(input, betraegeDerEingabe(input));
  // Daran bricht schreibePositionen das Speichern ab
  expect([...verweisIssues(positionen), ...flaecheIssues(positionen)]).toEqual([]);
  return { gespeichert: positionen.map((p) => [p.category, p.net, p.tax]), vorschau };
}

const JE_ZEHN = {
  gespeichert: [
    ["telefon", 7_000, 1_000],
    ["privatentnahme", 7_000, 1_000],
  ],
  vorschau: [{ net: 7_000, tax: 1_000 }],
};

describe("„davon privat“ teilt die Steuer laut Beleg", () => {
  it.each<Basis>(["brutto", "netto"])("neu erfasst (%s): 20,00 € zur Hälfte privat sind je 10,00 €", (basis) => {
    expect(ergebnis(erfasst(HAELFTE, basis), { 1900: "20,00" }, basis)).toEqual(JE_ZEHN);
  });

  it("neu erfasst mit der halben Steuer: Dem Betrieb bleiben 6,65 € statt 0,00 €", () => {
    expect(ergebnis(erfasst(HAELFTE, "brutto"), { 1900: "13,30" }, "brutto").gespeichert).toEqual([
      ["telefon", 7_000, 665],
      ["privatentnahme", 7_000, 665],
    ]);
  });

  it.each<[Basis, string]>([
    ["brutto", "80,00"],
    ["netto", "70,00"],
  ])("der private Teil als Betrag (%s %s €)", (basis, privatBetrag) => {
    const positionen = erfasst(HAELFTE, basis);
    const neu = aenderePositionen(positionen, positionen[1]!.key, { privatBetrag }, basis);
    expect(ergebnis(neu, { 1900: "20,00" }, basis)).toEqual(JE_ZEHN);
  });

  it("ein Betrag über dem gerechneten und unter dem Brutto laut Beleg", () => {
    // 140,00 € zu 0 % mit 20,00 € ausländischer Umsatzsteuer, davon 150,00 € privat
    const positionen = erfasst([["telefon", 14_000, 0, 0, "50"]], "brutto");
    const neu = aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "150,00" }, "brutto");
    expect(ergebnis(neu, { 0: "20,00" }, "brutto").gespeichert).toEqual([
      ["telefon", 875, 125],
      ["privatentnahme", 13_125, 1_875],
    ]);
  });

  it("ein netto zu hoher Betrag gilt, sobald er brutto passt", () => {
    // 150,00 € von 140,00 € netto geht nicht, von 166,60 € brutto schon
    const positionen = erfasst(HAELFTE, "netto");
    const neu = aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "150,00" }, "netto");
    const { positionen: brutto } = basisWechseln(neu, {}, "netto", "brutto");
    expect(ergebnis(brutto, {}, "brutto").gespeichert).toEqual([
      ["telefon", 1_395, 265],
      ["privatentnahme", 12_605, 2_395],
    ]);
  });

  it("ausländische Umsatzsteuer zu 0 %", () => {
    expect(ergebnis(erfasst([["telefon", 14_000, 0, 0, "50"]], "brutto"), { 0: "20,00" }, "brutto")).toEqual(JE_ZEHN);
  });

  it("neben einer betrieblichen Position desselben Satzes zählt nur der Teil der eigenen Position", () => {
    const zeilen = [
      ["telefon", 10_000, 1_900, 1900, "40"],
      ["software", 4_000, 760, 1900, ""],
    ] as const;
    expect(ergebnis(erfasst(zeilen, "brutto"), { 1900: "20,00" }, "brutto").gespeichert).toEqual([
      ["telefon", 6_000, 857],
      ["privatentnahme", 4_000, 572],
      ["software", 4_000, 571],
    ]);
  });

  it("ein Satz ohne „davon privat“ verteilt sich daneben wie bisher nach Netto", () => {
    const zeilen = [
      ["telefon", 424, 80, 1900, ""],
      ["software", 10_000, 1_900, 1900, ""],
      ["literatur", 10_000, 700, 700, "50"],
    ] as const;
    expect(ergebnis(erfasst(zeilen, "brutto"), { 1900: "19,81", 700: "6,00" }, "brutto").gespeichert).toEqual([
      ["telefon", 424, 81],
      ["software", 10_000, 1_900],
      ["literatur", 5_000, 300],
      ["privatentnahme", 5_000, 300],
    ]);
  });

  it("brutto erfasst und netto geöffnet teilt sich die Steuer gleich, der Rundungscent des Brutto zählt nicht", () => {
    const zeilen = [
      ["telefon", 1_098, 209, 1900, "26"],
      ["software", 15_933, 3_027, 1900, ""],
    ] as const;
    // 32,37 € laut Beleg, aus den Brutto gerechnet 32,36 €
    const gespeichert: readonly Zeile[] = [
      ["telefon", 812, 154],
      ["privatentnahme", 286, 54],
      ["software", 15_933, 3_029],
    ];
    expect(ergebnis(erfasst(zeilen, "brutto"), { 1900: "32,37" }, "brutto").gespeichert).toEqual(gespeichert);
    expect(ergebnis(oeffne(gespeichert, "netto", [{}, { parentId: 1 }, {}]).positionen, { 1900: "32,37" }, "netto").gespeichert).toEqual(gespeichert);
  });
});

describe("Gespeichertes „davon privat“ folgt einer geänderten Steuer laut Beleg", () => {
  // 100,00 € Telefon zu 40 % privat, gespeichert mit 14,29 € Steuer laut Beleg
  const VIERZIG: readonly Zeile[] = [
    ["telefon", 6_000, 857],
    ["privatentnahme", 4_000, 572],
  ];
  const BERICHTIGT = [
    ["telefon", 6_000, 1_140],
    ["privatentnahme", 4_000, 760],
  ];
  const geladen = (basis: Basis) => oeffne(VIERZIG, basis, [{}, { parentId: 1 }]);

  it.each<Basis>(["brutto", "netto"])("von 14,29 € auf 19,00 € berichtigt (%s): Betrieb 11,40 €, privat 7,60 €", (basis) => {
    const { positionen, steuer } = geladen(basis);
    expect(steuer).toEqual({ 1900: "14,29" });
    expect(positionen[1]!.prozent).toBe("40");
    expect(ergebnis(positionen, { 1900: "19,00" }, basis).gespeichert).toEqual(BERICHTIGT);
  });

  it("Feld „laut Beleg“ in der Ansicht Netto geleert", () => {
    expect(ergebnis(geladen("netto").positionen, {}, "netto").gespeichert).toEqual(BERICHTIGT);
  });

  it("§ 13b gewählt: Die Steuer laut Beleg gilt nicht mehr", () => {
    expect(ergebnis(geladen("netto").positionen, { 1900: "14,29" }, "netto", "eu").gespeichert).toEqual(BERICHTIGT);
  });

  it("nach dem Speichern umgeschaltet und dann berichtigt", () => {
    const { positionen, steuer } = geladen("brutto");
    const netto = basisWechseln(positionen, steuer, "brutto", "netto").positionen;
    expect(ergebnis(netto, steuer, "netto").gespeichert).toEqual(VIERZIG);
    expect(ergebnis(netto, { 1900: "19,00" }, "netto").gespeichert).toEqual(BERICHTIGT);
  });

  it("berichtigt und dann umgeschaltet", () => {
    const { positionen } = geladen("brutto");
    const netto = basisWechseln(positionen, { 1900: "19,00" }, "brutto", "netto").positionen;
    expect(ergebnis(netto, { 1900: "19,00" }, "netto").gespeichert).toEqual(BERICHTIGT);
  });

  it("ein gespeicherter Betrag bleibt, nur sein Teil der Steuer ändert sich", () => {
    // 100,00 € netto mit 14,29 €, davon 39,50 € brutto privat: 34,56 € und 4,94 €
    const zeilen: readonly Zeile[] = [
      ["telefon", 6_544, 935],
      ["privatentnahme", 3_456, 494],
    ];
    const { positionen } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }]);
    expect(positionen[1]!.privatBetrag).toBe("39,50");
    // 39,50 € × 19,00 / 119,00 = 6,31 €
    expect(ergebnis(positionen, { 1900: "19,00" }, "brutto").gespeichert).toEqual([
      ["telefon", 6_681, 1_269],
      ["privatentnahme", 3_319, 631],
    ]);
  });
});

it("kommt eine Position dazu, teilt „davon privat“ die Steuer, die seine Position dann noch trägt", () => {
  // Telefon 100,00 € mit 10,00 € laut Beleg, zur Hälfte privat; mit 100,00 € Software stehen 29,00 € da, je Position 14,50 €
  const zeilen: readonly Zeile[] = [
    ["telefon", 5_000, 500],
    ["privatentnahme", 5_000, 500],
  ];
  const { positionen } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }]);
  const software = { ...neuePosition(positionen, 1900), category: "software" as const };
  const neu = aenderePositionen([...positionen, software], software.key, { betrag: "119,00" }, "brutto");
  expect(ergebnis(neu, { 1900: "29,00" }, "brutto").gespeichert).toEqual([
    ["telefon", 5_000, 725],
    ["privatentnahme", 5_000, 725],
    ["software", 10_000, 1_450],
  ]);
});

it("nach einem neuen Prozentsatz zählt die Steuer laut Beleg, auch wenn der Satz bleibt", () => {
  // Je 100,00 € mit 30,00 € laut Beleg, früher mit 9,50 € privat geteilt: 40 % von 15,00 € sind 6,00 €
  const zeilen: readonly Zeile[] = [
    ["telefon", 5_000, 683],
    ["privatentnahme", 5_000, 950],
    ["software", 10_000, 1_367],
  ];
  const { positionen, steuer } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }, {}]);
  expect(ergebnis(aenderePositionen(positionen, positionen[1]!.key, { prozent: "40" }, "brutto"), steuer, "brutto").gespeichert).toEqual([
    ["telefon", 6_000, 900],
    ["privatentnahme", 4_000, 600],
    ["software", 10_000, 1_500],
  ]);
});

it("kommt eine Position dazu, zählt schon eine Abweichung von zwei Cent", () => {
  // Telefon 100,00 € mit 19,02 € laut Beleg, 40 % privat. Mit 100,00 € Software sind es 38,02 €, je Position 19,01 €
  const zeilen: readonly Zeile[] = [
    ["telefon", 6_000, 1_141],
    ["privatentnahme", 4_000, 761],
  ];
  const { positionen } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }]);
  const software = { ...neuePosition(positionen, 1900), category: "software" as const };
  const neu = aenderePositionen([...positionen, software], software.key, { betrag: "119,00" }, "brutto");
  expect(ergebnis(neu, {}, "brutto").gespeichert).toEqual([
    ["telefon", 6_000, 1_141],
    ["privatentnahme", 4_000, 760],
    ["software", 10_000, 1_901],
  ]);
});

it("neben einer eigenen Privatentnahme: 35,00 € auf 30,80 € berichtigt, Betrieb 30,80 € × 60 / 140 = 13,20 €", () => {
  const zeilen: readonly Zeile[] = [
    ["telefon", 6_000, 1_740],
    ["privatentnahme", 4_000, 760],
    ["privatentnahme", 4_000, 1_000],
  ];
  const { positionen } = oeffne(zeilen, "netto", [{}, { parentId: 1 }, {}]);
  expect(ergebnis(positionen, { 1900: "30,80" }, "netto").gespeichert).toEqual([
    ["telefon", 6_000, 1_320],
    ["privatentnahme", 4_000, 880],
    ["privatentnahme", 4_000, 880],
  ]);
});

it("ein eingegebener Betrag ersetzt den gespeicherten, auch wenn die Steuer dieselbe bleibt", () => {
  // Gespeichert 34,56 € und 4,94 € privat, neu eingegeben 35,00 € netto: 35,00 € × 14,29 / 100,00 = 5,00 €
  const zeilen: readonly Zeile[] = [
    ["telefon", 6_544, 935],
    ["privatentnahme", 3_456, 494],
  ];
  const { positionen, steuer } = oeffne(zeilen, "netto", [{}, { parentId: 1 }]);
  const neu = aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "35,00" }, "netto");
  expect(ergebnis(neu, steuer, "netto").gespeichert).toEqual([
    ["telefon", 6_500, 929],
    ["privatentnahme", 3_500, 500],
  ]);
});

describe("„davon privat“ behält seine Beträge", () => {
  // Telefon 33,15 € brutto sind 27,86 € und 5,29 €, davon 40 % privat 13,26 € mit 2,12 €. Nach Netto verteilt trüge es neben
  // der Software 11,10 € × 27,86 / 58,37 = 5,30 €, und ein Cent wanderte von ihr herüber
  const ANDERS_GERUNDET: readonly Zeile[] = [
    ["telefon", 1_672, 317],
    ["privatentnahme", 1_114, 212],
    ["software", 3_051, 581],
  ];
  const andersGerundet = () =>
    erfasst(
      [
        ["telefon", 2_786, 529, 1900, "40"],
        ["software", 3_051, 581, 1900, ""],
      ],
      "brutto",
    );

  it.each<[string, readonly Zeile[]]>([
    ["allein mit der Software", []],
    ["wenn sie nur in einer eigenen Privatentnahme steckt", [["privatentnahme", 4_000, 571]]],
  ])("neben einer Position, die anders rundet: %s", (_fall, dazu) => {
    const positionen = [...andersGerundet(), ...oeffne(dazu, "brutto").positionen];
    expect(ergebnis(positionen, {}, "brutto").gespeichert).toEqual([...ANDERS_GERUNDET, ...dazu]);
  });

  it("neben einer Position, die anders rundet: wenn nur in einem anderen Satz eine Steuer laut Beleg im Brutto steckt", () => {
    const siebenProzent: readonly Zeile[] = [
      ["buero", 10_000, 500, 700],
      ["internet", 2_000, 100, 700],
    ];
    const { positionen } = oeffne(siebenProzent, "brutto");
    const geaendert = aenderePositionen(positionen, positionen[1]!.key, { betrag: "32,10" }, "brutto");
    expect(ergebnis([...andersGerundet(), ...geaendert], {}, "brutto").gespeichert.slice(0, 3)).toEqual(ANDERS_GERUNDET);
  });

  // 100,00 € netto zu 19 %, davon 15,00 € privat: 12,60 € und 2,40 €, nach Netto wären es 2,39 €
  const RUNDUNGSCENT: readonly Zeile[] = [
    ["telefon", 8_740, 1_660],
    ["privatentnahme", 1_260, 240],
  ];
  const verweis = [{}, { parentId: 1 }];

  it.each<Basis>(["brutto", "netto"])("beim bloßen Speichern mit abweichender Steuer (%s)", (basis) => {
    // Neu verteilt bekäme das Telefon 3,35 € statt der gespeicherten 3,34 €
    const zeilen: readonly Zeile[] = [
      ["telefon", 775, 147],
      ["privatentnahme", 986, 187],
      ["software", 16_647, 3_163],
    ];
    const { positionen } = oeffne(zeilen, basis, [...verweis, {}]);
    expect(ergebnis(positionen, { 1900: "34,97" }, basis).gespeichert).toEqual(zeilen);
  });

  it("wenn sich brutto nur eine andere Position ändert", () => {
    const { positionen } = oeffne([...RUNDUNGSCENT, ["software", 5_000, 950]], "brutto", [...verweis, {}]);
    const neu = aenderePositionen(positionen, positionen[2]!.key, { betrag: "238,00" }, "brutto");
    expect(ergebnis(neu, {}, "brutto").gespeichert).toEqual([...RUNDUNGSCENT, ["software", 20_000, 3_800]]);
  });

  it.each(["11,94", "10,05"])("beim Umschalten auf netto neben einer auf %s € brutto geänderten Position", (betrag) => {
    const { positionen } = oeffne([...RUNDUNGSCENT, ["software", 1_003, 190]], "brutto", [...verweis, {}]);
    const anders = aenderePositionen(positionen, positionen[2]!.key, { betrag }, "brutto");
    const { positionen: netto, halten } = basisWechseln(anders, {}, "brutto", "netto");
    expect(ergebnis(netto, halten, "netto").gespeichert[1]).toEqual(["privatentnahme", 1_260, 240]);
  });

  it.each<[string, SteuerLautBeleg]>([
    ["ohne Steuer laut Beleg", {}],
    ["mit 13,50 € laut Beleg", { 1900: "13,50" }],
  ])("beim Umschalten nach zwei eingegebenen Beträgen %s", (_, steuer) => {
    const neu = erfasst(
      [
        ["telefon", 2_708, 514, 1900, "10"],
        ["internet", 4_871, 926, 1900, "10"],
      ],
      "brutto",
    );
    const mitErstem = aenderePositionen(neu, neu[1]!.key, { privatBetrag: "12,45" }, "brutto");
    const positionen = aenderePositionen(mitErstem, neu[3]!.key, { privatBetrag: "26,79" }, "brutto");
    const { positionen: netto, halten } = basisWechseln(positionen, steuer, "brutto", "netto");
    const entnahmen = (e: ReturnType<typeof ergebnis>) => e.gespeichert.filter(([kategorie]) => kategorie === "privatentnahme");
    expect(entnahmen(ergebnis(netto, { ...steuer, ...halten }, "netto"))).toEqual(entnahmen(ergebnis(positionen, steuer, "brutto")));
  });

  it("bei einer Abrechnung über einen Zeitraum, auch beim Umschalten: Die Steuer laut Beleg gehört zur Differenz", () => {
    const { positionen } = oeffne(RUNDUNGSCENT, "brutto", verweis);
    const steuer = { 1900: "5,00" };
    const { positionen: netto } = basisWechseln(positionen, steuer, "brutto", "netto", true);
    expect(netto[1]!.privatBetrag).toBe("12,60");
    const z = stand(netto, steuer, "netto");
    const zahlen = documentFigures(felder, z, detail({ kostensumme: 11_900, saldo: 1_000, betrag: 1_000 }), false);
    expect(documentInput(felder, z, zahlen).positions.map((p) => [p.net, p.tax])).toEqual([
      [8_740, null],
      [1_260, 240],
    ]);
  });
});

it("Fremdwährung: 80,00 USD privat von 160,00 USD sind 70,00 USD netto", () => {
  const f = { ...felder, currency: "USD", exchangeRate: "1,0812" } as DocumentFields;
  const positionen = erfasst(HAELFTE, "brutto");
  const z = stand(aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "80,00" }, "brutto"), { 1900: "20,00" }, "brutto");
  const daten = { ...detail(), document: { ...detail().document, currency: "USD" } } as unknown as Detail;
  expect(documentInput(f, z, documentFigures(f, z, daten, false)).positions.map((p) => p.net)).toEqual([7_000, 7_000]);
});

it.each([
  ["ausgelesen: keine Steuer auf dem Beleg", 0],
  ["schon im Formular gespeichert", null],
])("Fremdwährung mit § 13b behält beim bloßen Speichern sein Netto (%s)", (_, originalTax) => {
  // 40 % von 20,03 USD netto sind 8,01 USD; mit 19 % Steuer gerechnet wären es 8,02 USD
  const zeilen = [
    ["telefon", 1_202, null],
    ["privatentnahme", 801, 1],
  ] as const;
  const gespeichert = zeilen.map(([category, originalNet, parentId]) => ({
    ...{ category, ownAccountId: null, description: "", taxRate: 1900, net: 0, tax: 0, originalNet, parentId },
  }));
  const satz = { taxRate: 1900, net: 0, tax: 0, originalNet: 2_003, originalTax };
  const f = { ...felder, currency: "USD", exchangeRate: "1,0812", reverseCharge: "drittland" } as unknown as DocumentFields;
  const z = stand(positionenAusDetail(gespeichert, [satz], true, "netto", true), {}, "netto");
  const daten = { ...detail(), document: { ...detail().document, currency: "USD" } } as unknown as Detail;
  expect(documentInput(f, z, documentFigures(f, z, daten, false)).positions.map((p) => p.net)).toEqual([1_202, 801]);
});
