import { expect, it } from "vitest";
import { mitFaelligerUst } from "./euer-nachweis-ust.ts";
import type { EuerKontoBetrag } from "./journal-euer.ts";

const ust = (konto: string, betrag: number, ...kosten: [string | null, number][]): EuerKontoBetrag => ({
  zeile: "vereinnahmteUst",
  kontenrahmen: "SKR03",
  konto,
  betrag,
  ...(kosten.length > 0 ? { kostenanteile: kosten.map(([kost1, teil]) => ({ kost1, kost2: null, betrag: teil })) } : {}),
});

it("Teilzahlung mit Umbuchung: je Steuersatz ein Betrag auf dem Konto der fälligen Steuer, die übrigen Zeilen unverändert", () => {
  const erloes: EuerKontoBetrag = { zeile: "einnahmenSteuerpflichtig", kontenrahmen: "SKR03", konto: "8400", betrag: 50_000 };
  expect(mitFaelligerUst([ust("1766", 9_500), ust("1776", 4_750), erloes, ust("1766", -4_750), ust("1761", 700)])).toEqual([
    erloes,
    ust("1776", 9_500),
    ust("1771", 700),
  ]);
});

it("eine Umbuchung allein ergibt nichts, auch je Kostenstelle", () => {
  expect(mitFaelligerUst([ust("1766", -100, ["A", -60], ["B", -40]), ust("1776", 100, ["A", 60], ["B", 40])])).toEqual([]);
});

it("behält die Kostenstellen, auch wenn sie sich zusammen aufheben oder nur ein Teil eine trägt", () => {
  expect(mitFaelligerUst([ust("1766", 190, ["A", 100], ["B", 90]), ust("1776", 10)])).toEqual([ust("1776", 200, ["A", 100], ["B", 90], [null, 10])]);
  expect(mitFaelligerUst([ust("1766", 60, ["A", 60]), ust("1776", -60, ["B", -60])])).toEqual([ust("1776", 0, ["A", 60], ["B", -60])]);
});

it("trennt die Kontenrahmen: Rechnung im alten, Umbuchung mit der Zahlung im neuen", () => {
  const skr04 = (konto: string, betrag: number): EuerKontoBetrag => ({ ...ust(konto, betrag), kontenrahmen: "SKR04" });
  expect(mitFaelligerUst([ust("1766", 190), skr04("3816", -190), skr04("3806", 190)])).toEqual([ust("1776", 190)]);
});
