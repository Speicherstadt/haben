import { describe, expect, it } from "vitest";
import { ACCOUNTS } from "./kontenplan.ts";
import { istSteuerkonto } from "./steuerkonten.ts";
import { nachKost1, steuerzeilen, summeJeKost1, type Kost1Betrag } from "./steuer-kost1.ts";

const summe = (teile: readonly Kost1Betrag[]) => teile.reduce((s, t) => s + t.betrag, 0);

describe("nachKost1", () => {
  it("teilt nach Gewicht, die Summe stimmt exakt", () => {
    const teile = nachKost1(634, [
      { kost1: "A", betrag: 1_111 },
      { kost1: "B", betrag: 2_222 },
    ]);
    expect(teile).toEqual([
      { kost1: "A", betrag: 211 },
      { kost1: "B", betrag: 423 },
    ]);
    expect(summe(teile)).toBe(634);
  });

  it("die Reihenfolge der Gewichte spielt keine Rolle", () => {
    const gewichte = [
      { kost1: "B", betrag: 333 },
      { kost1: "C", betrag: 334 },
      { kost1: "A", betrag: 333 },
    ];
    expect(nachKost1(1, gewichte)).toEqual(nachKost1(1, [...gewichte].reverse()));
    expect(summe(nachKost1(1, gewichte))).toBe(1);
  });

  it("fasst gleiche KOST1 zusammen, null ist eine eigene Gruppe", () => {
    expect(
      nachKost1(300, [
        { kost1: "A", betrag: 100 },
        { kost1: null, betrag: 100 },
        { kost1: "A", betrag: 100 },
      ]),
    ).toEqual([
      { kost1: "A", betrag: 200 },
      { kost1: null, betrag: 100 },
    ]);
  });

  it("eine Gruppe bekommt alles; ohne Gewichte oder bei Summe 0 bleibt es ohne Kostenstelle", () => {
    expect(nachKost1(190, [{ kost1: "A", betrag: 1_000 }])).toEqual([{ kost1: "A", betrag: 190 }]);
    expect(nachKost1(190, [])).toEqual([{ kost1: null, betrag: 190 }]);
    expect(
      nachKost1(190, [
        { kost1: "A", betrag: 500 },
        { kost1: "B", betrag: -500 },
      ]),
    ).toEqual([{ kost1: null, betrag: 190 }]);
    expect(nachKost1(190, [{ kost1: "A", betrag: 0 }])).toEqual([{ kost1: null, betrag: 190 }]);
  });

  it("Gutschrift: negative Gewichte und negativer Betrag ergeben dieselben Anteile mit umgekehrtem Vorzeichen", () => {
    const gewichte = [
      { kost1: "A", betrag: 6_000 },
      { kost1: "B", betrag: 4_000 },
    ];
    const gutschrift = nachKost1(
      -1_900,
      gewichte.map((g) => ({ ...g, betrag: -g.betrag })),
    );
    expect(gutschrift).toEqual([
      { kost1: "A", betrag: -1_140 },
      { kost1: "B", betrag: -760 },
    ]);
    expect(summe(nachKost1(-7, gewichte))).toBe(-7);
  });
});

describe("summeJeKost1", () => {
  it("fasst je KOST1 zusammen und gibt einen Rest der Gruppe ohne Kostenstelle", () => {
    expect(
      summeJeKost1(
        [
          { kost1: "A", betrag: 100 },
          { kost1: "A", betrag: 50 },
          { kost1: "B", betrag: 0 },
        ],
        160,
      ),
    ).toEqual([
      { kost1: "A", betrag: 150 },
      { kost1: null, betrag: 10 },
    ]);
  });
});

describe("steuerzeilen", () => {
  const zeile = (betrag: number) => ({ account: "1776", debit: 0, credit: betrag, taxCode: "USt19" as const });

  it("ein Teil bleibt eine Zeile ohne euerGruppierung, KOST1 nur wenn vorhanden", () => {
    expect(steuerzeilen([{ kost1: null, betrag: 190 }], 0, zeile)).toEqual([zeile(190)]);
    expect(steuerzeilen([{ kost1: "A", betrag: 190 }], 0, zeile)).toEqual([{ ...zeile(190), kost1: "A" }]);
  });

  it("mehrere Teile tragen den Index des Satzes und nie KOST2", () => {
    const zeilen = steuerzeilen(
      [
        { kost1: "A", betrag: 114 },
        { kost1: "B", betrag: 0 },
        { kost1: "C", betrag: 76 },
      ],
      1,
      zeile,
    );
    expect(zeilen).toEqual([
      { ...zeile(114), kost1: "A", euerGruppierung: 1 },
      { ...zeile(76), kost1: "C", euerGruppierung: 1 },
    ]);
  });
});

describe("istSteuerkonto", () => {
  it.each(["SKR03", "SKR04"] as const)("%s: alle Steuerkonten, kein Erlös-, Aufwands- oder Personenkonto", (kr) => {
    const a = ACCOUNTS[kr];
    const steuer = [
      ...Object.values(a.ust),
      ...Object.values(a.ustNichtFaellig),
      ...Object.values(a.vorsteuer),
      a.vorsteuerNochNichtAbziehbar,
      a.ustRc,
      a.ustRcNochNichtEntstanden,
      a.vorsteuerRc,
      ...Object.values(a.vorsteuerIge),
      ...Object.values(a.ustIge),
    ];
    for (const konto of steuer) expect(istSteuerkonto(kr, konto), konto).toBe(true);
    for (const konto of [a.erloese[1900], a.forderungen, a.verbindlichkeiten, a.bank, a.skontiGewaehrt, a.privatentnahmen, "4530", "9999"]) {
      expect(istSteuerkonto(kr, konto), konto).toBe(false);
    }
  });

  it("die Nummern in SKR03 und SKR04 gehören nur zu ihrem Rahmen", () => {
    expect([istSteuerkonto("SKR03", "1576"), istSteuerkonto("SKR04", "1576")]).toEqual([true, false]);
    expect([istSteuerkonto("SKR04", "1406"), istSteuerkonto("SKR03", "1406")]).toEqual([true, false]);
  });
});
