import { describe, expect, it } from "vitest";
import {
  pendingRates,
  taxRateOnLeave,
  taxRateDate,
  taxRateFieldError,
  taxRatePresets,
  taxRateRows,
  averageRateConfirmed,
  confirmedRateOnLoad,
} from "./tax-rate-field.ts";

/*
 * Das Steuersatz-Feld am Eingangsbeleg (#696) ohne React: welche Zeilen die Liste beim Tippen zeigt und was das Verlassen
 * übernimmt. Bedienung im Browser: e2e/steuersatz.spec.ts.
 */

const TODAY = "2026-09-15";
const presets = taxRatePresets({ date: TODAY });
const rows = (text: string, typed = true, allowCustom = true) => taxRateRows(text, presets, typed, allowCustom).map((z) => [z.rate, z.isNew]);

describe("taxRatePresets", () => {
  it("19, 7 und 0 % mit Zeile darunter; bei § 13b ohne 0 %", () => {
    expect(presets.map((z) => [z.rate, z.meta])).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(taxRatePresets({ date: TODAY, withoutZero: true }).map((z) => z.rate)).toEqual([1900, 700]);
  });

  it("nimmt die eigenen Sätze des Belegs dazu, gekennzeichnet, je einmal", () => {
    expect(taxRatePresets({ date: TODAY, extra: [780, 1900, 780] }).map((z) => [z.rate, z.meta])).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
      [780, "Eigener Satz, § 24 UStG"],
    ]);
  });
});

describe("taxRateRows beim Tippen", () => {
  it("ohne Eingabe seit dem Öffnen alle Sätze", () => {
    expect(rows("19 %", false)).toEqual([
      [1900, false],
      [700, false],
      [0, false],
    ]);
  });

  it("„1“: zuerst die passende Vorgabe 19 %, der eigene Satz 1 % als letzte Zeile", () => {
    expect(rows("1")).toEqual([
      [1900, false],
      [100, true],
    ]);
  });

  it("„7“ ist die Vorgabe; „7,8“ und „7.8“ der eigene Satz", () => {
    expect(rows("7")).toEqual([[700, false]]);
    expect(rows("7,8")).toEqual([[780, true]]);
    expect(rows("7.8 %")).toEqual([[780, true]]);
  });

  it("„0“ ist die Vorgabe, „0,5“ ein eigener Satz", () => {
    expect(rows("0")).toEqual([[0, false]]);
    expect(rows("0,5")).toEqual([[50, true]]);
  });

  it("über 25 % oder keine Zahl: keine Zeile", () => {
    expect(rows("26")).toEqual([]);
    expect(rows("x")).toEqual([]);
  });

  it("ohne freien Text (§ 13b) nur die Vorgaben", () => {
    expect(rows("1", true, false)).toEqual([[1900, false]]);
    expect(rows("7,8", true, false)).toEqual([]);
  });

  it("ein eigener Satz, den der Beleg schon hat, steht als Vorgabe, nicht noch einmal neu", () => {
    const withDocument = taxRatePresets({ date: TODAY, extra: [780] });
    expect(taxRateRows("7,8", withDocument, true, true).map((z) => [z.rate, z.isNew])).toEqual([[780, false]]);
  });
});

describe("taxRateOnLeave: nur Eindeutiges, sonst zurück", () => {
  it("leer oder unverändert stellt den Wert wieder her", () => {
    expect(taxRateOnLeave("", presets, 1900, true)).toEqual({ revert: true });
    expect(taxRateOnLeave("19 %", presets, 1900, true)).toEqual({ revert: true });
  });

  it("eine Vorgabe genau getippt gilt, auch wenn ein eigener Satz mit derselben Ziffer anfinge", () => {
    expect(taxRateOnLeave("7", presets, 1900, true)).toEqual({ rate: 700 });
    expect(taxRateOnLeave("19", presets, 700, true)).toEqual({ rate: 1900 });
    expect(taxRateOnLeave("0", presets, 1900, true)).toEqual({ rate: 0 });
  });

  it("ein eigener Satz ohne passende Vorgabe gilt", () => {
    expect(taxRateOnLeave("7,8", presets, 1900, true)).toEqual({ rate: 780 });
    expect(taxRateOnLeave("5,5 %", presets, 1900, true)).toEqual({ rate: 550 });
    expect(taxRateOnLeave("25", presets, 1900, true)).toEqual({ rate: 2500 });
  });

  it("nicht eindeutig springt still auf den vorigen Satz zurück, ohne Fehlertext und ohne Aufzählung", () => {
    // „1“ passt auf 19 % und 1 %: nie still 1 %, sondern der bisherige Satz
    expect(taxRateOnLeave("1", presets, 700, true)).toEqual({ revert: true });
    expect(taxRateOnLeave("7,825", presets, 1900, true)).toEqual({ revert: true });
    expect(taxRateOnLeave("abc", presets, 1900, true)).toEqual({ revert: true });
  });

  it("über 25 % bleibt stehen, damit das Feld ihn als ungültig zeigt (Vorgabe des Maintainers)", () => {
    expect(taxRateOnLeave("26", presets, 1900, true)).toEqual({ rate: 2600 });
    expect(taxRateOnLeave("25,01", presets, 1900, true)).toEqual({ rate: 2501 });
    expect(taxRateOnLeave("100 %", presets, 1900, true)).toEqual({ rate: 10_000 });
  });

  it("eindeutig ist auch ein eigener Satz, der keine Vorgabe beginnt („16“)", () => {
    expect(taxRateOnLeave("16", presets, 1900, true)).toEqual({ rate: 1600 });
  });

  it("ohne freien Text (§ 13b) springt ein eigener Satz zurück", () => {
    expect(taxRateOnLeave("7,8", taxRatePresets({ date: TODAY, withoutZero: true }), 1900, false)).toEqual({ revert: true });
  });
});

describe("taxRateFieldError", () => {
  it("über 25 % ist das Feld rot: „Höchstens 25 %.“; sonst kein Fehler", () => {
    expect(taxRateFieldError(2600)).toBe("Höchstens 25 %.");
    expect(taxRateFieldError(2501)).toBe("Höchstens 25 %.");
    expect([2500, 780, 1900, 0].map(taxRateFieldError)).toEqual([null, null, null, null]);
  });
});

describe("Vorgaben nach dem Tag der Leistung (§ 27 Abs. 1 UStG)", () => {
  const rowsOn = (date: string) => taxRatePresets({ date }).map((z) => [z.rate, z.meta]);

  it("im 2. Halbjahr 2020 16 % und 5 % mit ihrem Zeitraum, davor und danach 19 % und 7 %", () => {
    expect(rowsOn("2020-06-30")).toEqual([
      [1900, "Regelsatz"],
      [700, "Ermäßigt"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(rowsOn("2020-07-01")).toEqual([
      [1600, "Regelsatz 01.07.–31.12.2020"],
      [500, "Ermäßigt 01.07.–31.12.2020"],
      [0, "Ohne Umsatzsteuer"],
    ]);
    expect(rowsOn("2020-12-31").map(([rate]) => rate)).toEqual([1600, 500, 0]);
    expect(rowsOn("2021-01-01").map(([rate]) => rate)).toEqual([1900, 700, 0]);
  });

  it("„16“ ist im 2. Halbjahr 2020 die Vorgabe, danach ein eigener Satz", () => {
    expect(taxRateRows("16", taxRatePresets({ date: "2020-10-01" }), true, true).map((z) => [z.rate, z.isNew])).toEqual([[1600, false]]);
    expect(taxRateRows("16", taxRatePresets({ date: TODAY }), true, true).map((z) => [z.rate, z.isNew])).toEqual([[1600, true]]);
  });

  it("maßgeblich ist das Ende der Leistung, sonst ihr Anfang, sonst das Belegdatum", () => {
    expect(taxRateDate({ documentDate: "2021-01-15", serviceFrom: "2020-11-01", serviceTo: "2020-11-30" })).toBe("2020-11-30");
    expect(taxRateDate({ documentDate: "2021-01-15", serviceFrom: "2020-12-01", serviceTo: "" })).toBe("2020-12-01");
    expect(taxRateDate({ documentDate: "2020-12-31", serviceFrom: "", serviceTo: "" })).toBe("2020-12-31");
  });
});

// Die Bestätigung § 24 gilt dem Satz, für den sie gesetzt wurde (#696): Ein anderer eigener Satz danach braucht eine neue
describe("Bestätigung des Durchschnittssatzes", () => {
  const date = "2026-11-20";
  it("gilt für den bestätigten eigenen Satz", () => {
    expect(averageRateConfirmed(780, [1900, 780], date)).toBe(true);
  });
  it("gilt nicht mehr, wenn der eigene Satz danach ein anderer ist: 7,8 % bestätigt, dann 20 %", () => {
    expect(averageRateConfirmed(780, [1900, 2000], date)).toBe(false);
  });
  it("gilt nicht ohne Haken und nicht ohne eigenen Satz", () => {
    expect(averageRateConfirmed(null, [780], date)).toBe(false);
    expect(averageRateConfirmed(780, [1900, 700], date)).toBe(false);
  });
  it("richtet sich nach dem Tag der Leistung: 16 % bestätigt gilt 2026, im 2. Halbjahr 2020 ist 16 % kein eigener Satz", () => {
    expect(averageRateConfirmed(1600, [1600], date)).toBe(true);
    expect(averageRateConfirmed(1600, [1600], "2020-11-10")).toBe(false);
  });
  it("der Satz eines gespeicherten Belegs mit Haken: der eigene am Tag der Leistung, sonst keiner", () => {
    expect(confirmedRateOnLoad(true, [1900, 780], date)).toBe(780);
    expect(confirmedRateOnLoad(false, [1900, 780], date)).toBeNull();
    expect(confirmedRateOnLoad(true, [1900, 700], date)).toBeNull();
  });
});

// Welche Sätze warten in der Summenzeile auf die Bestätigung § 24 (#696)
describe("pendingRates", () => {
  const rows = [
    { taxRate: 1900, deductible: true },
    { taxRate: 780, deductible: true },
  ];
  const open = { booked: false, confirmed: false, reverseCharge: false, date: "2026-11-20", rows };
  it("ein unbestätigter eigener Satz wartet", () => {
    expect(pendingRates(open)).toEqual([780]);
  });
  it("bestätigt wartet nichts", () => {
    expect(pendingRates({ ...open, confirmed: true })).toEqual([]);
  });
  it("ohne abziehbaren Teil wartet nichts, etwa beim Kleinunternehmer", () => {
    expect(pendingRates({ ...open, rows: [{ taxRate: 780, deductible: false }] })).toEqual([]);
  });
  it("ein gebuchter Beleg wartet nicht mehr: 19 % im November 2020, vor dem Update gebucht, zeigt die gebuchte Vorsteuer", () => {
    expect(pendingRates({ ...open, booked: true, date: "2020-11-10", rows: [{ taxRate: 1900, deductible: true }] })).toEqual([]);
    expect(pendingRates({ ...open, date: "2020-11-10", rows: [{ taxRate: 1900, deductible: true }] })).toEqual([1900]);
  });
});

describe("§ 13b im 2. Halbjahr 2020", () => {
  it("bietet 19 % und 7 % an wie bisher", () => {
    expect(taxRatePresets({ date: "2020-11-10", withoutZero: true }).map((entry) => entry.rate)).toEqual([1900, 700]);
  });
});
