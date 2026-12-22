import { formatDecimal } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { documentInputSchema } from "../../../server/modules/belege/beleg-schema.ts";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import { aenderePositionen, type Basis, type PositionState, type SteuerLautBeleg, wechsleBasis } from "./-beleg-positionen.ts";
import { documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { betrieblichJeSatz } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

// beleg-eingabe.ts rechnet ohne Datenbank, holt aber über positionen.ts den Client (siehe -beleg-privatanteil-speichern.test.ts)
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

const felder = {
  ...{ supplierName: "Funknetz Mobil GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "MF-0815", note: "" },
  ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null },
  ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
  ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
} as unknown as DocumentFields;
const detail = (abrechnung: object | null = null) =>
  ({
    document: { vorsteuerAbzug: true, currency: "EUR", abrechnung },
    amounts: [],
    privatanteilAmBeleg: false,
    kleinunternehmer: false,
    ohneVorsteuerabzug: false,
  }) as unknown as Detail;

type Zeile = readonly [category: string, net: number, tax: number, taxRate?: number];

/** Ein gespeicherter Beleg, geöffnet wie im Formular: Positionen und die Steuer, die als „laut Beleg“ kommt; `dazu` je Zeile */
function oeffne(zeilen: readonly Zeile[], basis: Basis, dazu: readonly { parentId?: number; kost1Id?: string }[] = []) {
  const positionen = zeilen.map(([category, net, tax, taxRate = 1900], i) => ({
    ...{ category, ownAccountId: null, description: "", taxRate, net, tax, originalNet: null, parentId: null, ...dazu[i] },
  }));
  const saetze = [...new Set(positionen.map((p) => p.taxRate))].map((taxRate) => {
    const summe = (feld: "net" | "tax") => positionen.reduce((s, p) => (p.taxRate === taxRate ? s + p[feld] : s), 0);
    return { taxRate, net: summe("net"), tax: summe("tax"), originalNet: null, originalTax: null };
  });
  const steuer: SteuerLautBeleg = Object.fromEntries(abweichendeSteuer(positionen, saetze, false, false).map((a) => [a.taxRate, formatDecimal(a.tax)]));
  return { positionen: positionenAusDetail(positionen, saetze, false, basis), saetze, steuer };
}

const stand = (positionen: PositionState[], steuerLautBeleg: SteuerLautBeleg, basis: Basis) =>
  ({ positionen, steuerLautBeleg, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt: "", basis }) as unknown as DocumentRows;

/** Netto und Steuer je Position, wie saveDocument sie speichert, und was die Vorschau dem Betrieb zeigt */
function ergebnis(positionen: PositionState[], steuerLautBeleg: SteuerLautBeleg, basis: Basis, reverseCharge: "eu" | null = null) {
  const f = { ...felder, reverseCharge } as DocumentFields;
  const z = stand(positionen, steuerLautBeleg, basis);
  const zahlen = documentFigures(f, z, detail(), false);
  const input = documentInputSchema.parse(documentInput(f, z, zahlen));
  const gespeichert = positionenDerEingabe(input, betraegeDerEingabe(input)).map((p) => [p.category, p.net, p.tax]);
  return { gespeichert, vorschau: betrieblichJeSatz(zahlen) };
}

// 100,00 € Telefon und 40,00 € ganz privat zu 19 %, gespeichert mit 20,00 € Steuer laut Beleg
const ZWANZIG: readonly Zeile[] = [
  ["telefon", 10_000, 1_429],
  ["privatentnahme", 4_000, 571],
];
const NEU_VERTEILT = {
  gespeichert: [
    ["telefon", 10_000, 1_900],
    ["privatentnahme", 4_000, 760],
  ],
  vorschau: [{ net: 10_000, tax: 1_900 }],
};

describe("Gespeicherte Steuer einer Privatentnahme, wenn sich die Steuer ihres Satzes ändert", () => {
  it.each<Basis>(["brutto", "netto"])("Steuer laut Beleg von 20,00 € auf 26,60 € berichtigt (%s): Betrieb 19,00 €, Entnahme 7,60 €", (basis) => {
    const { positionen, steuer } = oeffne(ZWANZIG, basis);
    expect(steuer).toEqual({ 1900: "20,00" });
    expect(ergebnis(positionen, { 1900: "26,60" }, basis)).toEqual(NEU_VERTEILT);
  });

  it("Feld „laut Beleg“ in der Ansicht Netto geleert: Haben rechnet auch die Entnahme aus dem Satz", () => {
    expect(ergebnis(oeffne(ZWANZIG, "netto").positionen, {}, "netto")).toEqual(NEU_VERTEILT);
  });

  it("§ 13b gewählt: Die Steuer laut Beleg gilt nicht mehr, auch nicht für die Entnahme", () => {
    const { positionen, steuer } = oeffne(ZWANZIG, "brutto");
    expect(ergebnis(wechsleBasis(positionen, "netto"), steuer, "netto", "eu")).toEqual(NEU_VERTEILT);
  });

  it.each<Basis>(["brutto", "netto"])("falsch gelesenes Netto von 50,00 € auf 100,00 € berichtigt (%s), die Steuer laut Beleg bleibt 26,60 €", (basis) => {
    const falsch: readonly Zeile[] = [
      ["telefon", 5_000, 1_478],
      ["privatentnahme", 4_000, 1_182],
    ];
    const { positionen, steuer } = oeffne(falsch, basis);
    const neu = aenderePositionen(positionen, positionen[0]!.key, { betrag: basis === "brutto" ? "119,00" : "100,00" }, basis, steuer);
    expect(ergebnis(neu, steuer, basis)).toEqual(NEU_VERTEILT);
  });

  it("in Netto geleert und auf Brutto umgeschaltet: Die Entnahme steht mit 47,60 € da und trägt 7,60 €", () => {
    const neu = wechsleBasis(oeffne(ZWANZIG, "netto").positionen, "brutto");
    expect(neu.map((p) => p.betrag)).toEqual(["119,00", "47,60"]);
    expect(ergebnis(neu, {}, "brutto")).toEqual(NEU_VERTEILT);
  });

  it("ausländische Umsatzsteuer zu 0 % von 20,00 € auf 28,00 € berichtigt: 8,00 € gehören zur Entnahme", () => {
    const ohneSatz = ZWANZIG.map(([category, net, tax]): Zeile => [category, net, tax, 0]);
    const { positionen } = oeffne(ohneSatz, "brutto");
    expect(ergebnis(positionen, { 0: "28,00" }, "brutto")).toEqual({
      gespeichert: [
        ["telefon", 10_000, 2_000],
        ["privatentnahme", 4_000, 800],
      ],
      vorschau: [{ net: 10_000, tax: 2_000 }],
    });
  });
});

describe("Gespeicherte Steuer einer Privatentnahme bleibt", () => {
  // Gespeichert trägt die Entnahme 12,60 € und 2,40 €; nach Netto verteilt wären es 2,39 €
  const RUNDUNGSCENT: readonly Zeile[] = [
    ["telefon", 10_000, 1_900],
    ["privatentnahme", 1_260, 240],
  ];

  it.each<[string, readonly Zeile[], Basis, SteuerLautBeleg]>([
    ["mit Rundungscent, brutto", RUNDUNGSCENT, "brutto", {}],
    ["mit Rundungscent, netto mit festgehaltener Steuer", RUNDUNGSCENT, "netto", { 1900: "21,40" }],
    ["mit Steuer laut Beleg, brutto", ZWANZIG, "brutto", { 1900: "20,00" }],
    ["mit Steuer laut Beleg, netto", ZWANZIG, "netto", { 1900: "20,00" }],
  ])("beim bloßen Speichern: %s", (_fall, zeilen, basis, steuer) => {
    const { gespeichert, vorschau } = ergebnis(oeffne(zeilen, basis).positionen, steuer, basis);
    expect(gespeichert).toEqual(zeilen);
    expect(vorschau).toEqual([{ net: zeilen[0]![1], tax: zeilen[0]![2] }]);
  });

  it("beim bloßen Speichern neben „davon privat“ im selben Satz", () => {
    // Nach Netto verteilt wären es 21,40 € × 12,60 / 112,60 = 2,39 €
    const zeilen: readonly Zeile[] = [["telefon", 6_000, 1_140], ["privatentnahme", 4_000, 760], RUNDUNGSCENT[1]!];
    const { positionen } = oeffne(zeilen, "netto", [{}, { parentId: 1 }]);
    expect(ergebnis(positionen, { 1900: "21,40" }, "netto")).toEqual({ gespeichert: zeilen, vorschau: [{ net: 6_000, tax: 1_140 }] });
  });

  it("neben einem zweiten Steuersatz, dessen Steuer nicht mitzählt", () => {
    const { positionen } = oeffne([...RUNDUNGSCENT, ["software", 5_000, 350, 700]], "netto");
    expect(ergebnis(positionen, { 1900: "21,40" }, "netto").gespeichert).toEqual([...RUNDUNGSCENT, ["software", 5_000, 350]]);
  });

  it("gebucht: Die Vorschau zeigt die gebuchte Aufteilung, auch wo Haben heute anders runden würde", () => {
    // Plus und Minus im Satz: Heute bekäme die Entnahme 2,39 €
    const { positionen, saetze, steuer } = oeffne([RUNDUNGSCENT[0]!, ["software", -5_000, -950], RUNDUNGSCENT[1]!], "netto");
    const gebucht = { ...detail(), amounts: saetze } as unknown as Detail;
    expect(documentFigures(felder, stand(positionen, steuer, "netto"), gebucht, true).entnahmen?.get(1900)).toEqual({ net: 1_260, tax: 240 });
  });

  it("wenn sich brutto nur eine andere Position ändert: 15,00 € privat bleiben 15,00 €", () => {
    const { positionen } = oeffne(RUNDUNGSCENT, "brutto");
    const neu = aenderePositionen(positionen, positionen[0]!.key, { betrag: "238,00" }, "brutto");
    expect(ergebnis(neu, {}, "brutto")).toEqual({
      gespeichert: [
        ["telefon", 20_000, 3_800],
        ["privatentnahme", 1_260, 240],
      ],
      vorschau: [{ net: 20_000, tax: 3_800 }],
    });
  });
});

it("Vorschau einer neuen Privatentnahme zeigt mit Steuer laut Beleg, was gespeichert wird: 14,29 €", () => {
  const neu = oeffne(
    [
      ["telefon", 10_000, 1_900],
      ["privatentnahme", 4_000, 760],
    ],
    "brutto",
  ).positionen.map((p) => ({ ...p, tax: null }));
  expect(ergebnis(neu, { 1900: "20,00" }, "brutto")).toEqual({ gespeichert: ZWANZIG, vorschau: [{ net: 10_000, tax: 1_429 }] });
});

it("Vorschau mit „davon privat“ zeigt 3,80 €, wenn die gespeicherte Entnahme mehr trägt als die berichtigte Steuer", () => {
  const { positionen } = oeffne(
    [
      ["telefon", 2_000, 571],
      ["privatentnahme", 8_000, 2_286],
    ],
    "brutto",
    [{}, { parentId: 1 }],
  );
  expect(ergebnis(positionen, { 1900: "19,00" }, "brutto")).toEqual({
    gespeichert: [
      ["telefon", 2_000, 380],
      ["privatentnahme", 8_000, 1_520],
    ],
    vorschau: [{ net: 2_000, tax: 380 }],
  });
});

describe("Privatentnahme neben „davon privat“ im selben Satz", () => {
  // Von 100,00 € Telefon sind 40,00 € privat, dazu 40,00 € ganz privat
  const mitBeidem = (betrieb: number, davonPrivat: number, privat: number): readonly Zeile[] => [
    ["telefon", 6_000, betrieb],
    ["privatentnahme", 4_000, davonPrivat],
    ["privatentnahme", 4_000, privat],
  ];

  it.each<Basis>(["brutto", "netto"])("28,00 € auf 15,00 € berichtigt (%s): Betrieb 15,00 € × 60 / 140 = 6,43 €", (basis) => {
    const { positionen } = oeffne(mitBeidem(1_200, 800, 800), basis, [{}, { parentId: 1 }, {}]);
    const { gespeichert, vorschau } = ergebnis(positionen, { 1900: "15,00" }, basis);
    expect(gespeichert).toEqual(mitBeidem(643, 428, 429));
    expect(vorschau).toEqual([{ net: 6_000, tax: 643 }]);
  });

  it("35,00 € auf 26,60 € berichtigt, „davon privat“ passt noch: Betrieb 26,60 € × 60 / 140 = 11,40 €", () => {
    const { positionen } = oeffne(mitBeidem(1_740, 760, 1_000), "brutto", [{}, { parentId: 1 }, {}]);
    expect(ergebnis(positionen, { 1900: "26,60" }, "brutto").gespeichert).toEqual(mitBeidem(1_140, 760, 760));
  });

  it("ein zweiter Satz zählt nicht mit: 9,80 € zu 7 % teilen sich in 7,00 € und 2,80 €", () => {
    const siebenProzent: readonly Zeile[] = [
      ["software", 10_000, 500, 700],
      ["privatentnahme", 4_000, 200, 700],
    ];
    const { positionen } = oeffne([...mitBeidem(1_200, 800, 800), ...siebenProzent], "brutto", [{}, { parentId: 1 }]);
    expect(ergebnis(positionen, { 1900: "15,00", 700: "9,80" }, "brutto").gespeichert).toEqual([
      ...mitBeidem(643, 428, 429),
      ["software", 10_000, 700],
      ["privatentnahme", 4_000, 280],
    ]);
  });
});

it("Vorschau mit zwei Betrieben teilt die Steuer der Positionen wie das Speichern", () => {
  const daten = {
    ...detail(),
    kostenstellen: ["pv", "lehre"].map((id) => ({ id, betriebId: id })),
    betriebe: ["pv", "lehre"].map((id) => ({ id, isFallback: id === "pv", ohneVorsteuerabzug: id === "lehre" })),
  } as unknown as Detail;
  const { positionen } = oeffne(
    [
      ["telefon", 6_000, 857],
      ["telefon", 4_000, 572],
      ["privatentnahme", 4_000, 571],
    ],
    "brutto",
    [{ kost1Id: "pv" }, { kost1Id: "lehre" }],
  );
  const { vorsteuerBeleg } = documentFigures(felder, stand(positionen, { 1900: "26,60" }, "brutto"), daten, false);
  expect(vorsteuerBeleg.positionen?.map((p) => p.tax)).toEqual([1_140, 760]);
});

it("Abrechnung über einen Zeitraum: Die Entnahme behält ihre Steuer, die Steuer laut Beleg gehört zur Differenz", () => {
  const z = stand(oeffne(ZWANZIG, "netto").positionen, { 1900: "26,60" }, "netto");
  const zahlen = documentFigures(felder, z, detail({ kostensumme: 16_000, saldo: 1_000, betrag: 1_000 }), false);
  expect(documentInput(felder, z, zahlen).positions.map((p) => p.tax)).toEqual([null, 571]);
  expect(zahlen.entnahmen?.get(1900)).toEqual({ net: 4_000, tax: 571 });
});
