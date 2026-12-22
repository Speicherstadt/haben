import { describe, expect, it } from "vitest";
import { lexwareReverseCharge, REVERSE_CHARGE_FIELDS, unknownLexwareReverseCharge } from "./legacy-13b.ts";

/* § 13b- und Erwerbskategorien von Lexware Office und ihre Kennzahlen (#2706), Namen aus der Lexware-Hilfe (Artikel 548213 bis 548216) */

const position = (name: string, net: number, rate = 1900) => ({ name, net, rate });
const DATE = "2026-03-10";

describe("lexwareReverseCharge", () => {
  it.each(["Fremdleistungen", "Beratung", "Fortbildung", "Lizenzen und Konzessionen", "Werbung"])(
    "%s: EU in Kz 46, 47, 67, Drittland in Kz 84, 85, 67",
    (name) => {
      expect(lexwareReverseCharge([position(`${name} §13b`, 5_000)], DATE)).toEqual([{ net: 5_000, vatFields: { rate: 1900, net: "46", tax: ["47", "67"] } }]);
      expect(lexwareReverseCharge([position(`${name} §13b Drittland`, 5_000)], DATE)).toEqual([
        { net: 5_000, vatFields: { rate: 1900, net: "84", tax: ["85", "67"] } },
      ]);
    },
  );

  it("Bauleistungen: Kz 84, 85, 67", () => {
    expect(lexwareReverseCharge([position("Bauleistungen §13b", 9_000)], DATE)).toEqual([
      { net: 9_000, vatFields: { rate: 1900, ...REVERSE_CHARGE_FIELDS.other } },
    ]);
  });

  it.each(["Fremdleistungen § 13b", "Fremdleistungen §\u00a013b", "Fremdleistungen §\u202f13 b", "FREMDLEISTUNGEN §13B"])("Schreibweise „%s“", (name) => {
    expect(lexwareReverseCharge([position(name, 5_000)], DATE)[0]!.vatFields).toMatchObject({ net: "46" });
  });

  it("fasst Positionen je Kennzahl und Satz zusammen und lässt andere Kategorien weg", () => {
    const positions = [
      position("Beratung §13b", 1_000),
      position("Bürobedarf", 7_000),
      position("Werbung §13b", 500),
      position("Lizenzen und Konzessionen §13b", 300, 700),
      position("Werbung §13b Drittland", -200),
    ];
    expect(lexwareReverseCharge(positions, DATE)).toEqual([
      { net: 1_500, vatFields: { rate: 1900, net: "46", tax: ["47", "67"] } },
      { net: 300, vatFields: { rate: 700, net: "46", tax: ["47", "67"] } },
      { net: -200, vatFields: { rate: 1900, net: "84", tax: ["85", "67"] } },
    ]);
  });

  it("nimmt ohne Satz den Regelsatz am Belegdatum, 16 % im 2. Halbjahr 2020", () => {
    const rate = (date: string) => lexwareReverseCharge([position("Beratung §13b", 1_000, 0)], date)[0]!.vatFields!.rate;
    expect([rate("2020-06-30"), rate("2020-07-01"), rate("2020-12-31"), rate("2021-01-01")]).toEqual([1900, 1600, 1600, 1900]);
  });

  it("eine § 13b-Kategorie ohne bekannte Kennzahlen: null statt geraten", () => {
    const positions = [position("Schrottlieferungen §13b", 1_000), position("Beratung §13b", 500)];
    expect(lexwareReverseCharge(positions, DATE)).toEqual([
      { net: 1_000, vatFields: null },
      { net: 500, vatFields: { rate: 1900, net: "46", tax: ["47", "67"] } },
    ]);
    expect(unknownLexwareReverseCharge(positions, DATE)).toEqual(["Schrottlieferungen §13b"]);
  });

  it.each(["Innergemeinschaftlicher Erwerb", "innergemeinschaftlicher\u00a0Erwerb"])("„%s“: Kz 89 zu 19 %, Kz 93 zu 7 %, Vorsteuer in Kz 61", (name) => {
    expect(lexwareReverseCharge([position(name, 5_000), position(name, 3_000, 700), position(name, -1_000)], DATE)).toEqual([
      { net: 4_000, vatFields: { rate: 1900, net: "89", tax: ["61"] } },
      { net: 3_000, vatFields: { rate: 700, net: "93", tax: ["61"] } },
    ]);
  });

  it.each([
    [1600, "16"],
    [500, "5"],
    [0, "0"],
  ])("Erwerb zu %i Basispunkten: null statt geraten, auch ohne Satz", (rate, percent) => {
    const positions = [position("Innergemeinschaftlicher Erwerb", 2_000, rate), position("Innergemeinschaftlicher Erwerb", 500)];
    expect(lexwareReverseCharge(positions, "2020-08-05")).toEqual([
      { net: 2_000, vatFields: null },
      { net: 500, vatFields: { rate: 1900, net: "89", tax: ["61"] } },
    ]);
    expect(unknownLexwareReverseCharge(positions, "2020-08-05")).toEqual([`Innergemeinschaftlicher Erwerb, ${percent}\u00a0%`]);
  });

  it("Erwerb zu 0 % im Jahr 2026: null, nicht der Regelsatz", () => {
    // Solarmodule, § 12 Abs. 3 Nr. 2 UStG: Kz 90 (Vordruck USt 1 A 2026, Zeile 27), nicht Kz 89 und 61
    const positions = [position("Innergemeinschaftlicher Erwerb", 4_000, 0)];
    expect(lexwareReverseCharge(positions, DATE)).toEqual([{ net: 4_000, vatFields: null }]);
    expect(unknownLexwareReverseCharge(positions, DATE)).toEqual(["Innergemeinschaftlicher Erwerb, 0\u00a0%"]);
  });

  it("andere Kategorien, auch mit ähnlichen Namen, sind keine", () => {
    const names = ["Fremdleistungen", "Beratung", "Werbung", "Bauleistungen", "Raum 13", "Innergemeinschaftliche Lieferung", "Erwerb", ""];
    expect(
      lexwareReverseCharge(
        names.map((n) => position(n, 1_000)),
        DATE,
      ),
    ).toEqual([]);
    expect(
      unknownLexwareReverseCharge(
        names.map((n) => position(n, 1_000)),
        DATE,
      ),
    ).toEqual([]);
  });
});
