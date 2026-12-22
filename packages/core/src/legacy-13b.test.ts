import { describe, expect, it } from "vitest";
import { lexwareReverseCharge, REVERSE_CHARGE_FIELDS, unknownLexwareReverseCharge } from "./legacy-13b.ts";

/* § 13b-Kategorien von Lexware Office und ihre Kennzahlen (#2706), Namen aus der Lexware-Hilfe (Artikel 548214 bis 548216) */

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
    expect(unknownLexwareReverseCharge(positions)).toEqual(["Schrottlieferungen §13b"]);
  });

  it("Kategorien ohne § 13b, auch mit ähnlichen Namen, sind keine", () => {
    const names = ["Fremdleistungen", "Beratung", "Werbung", "Bauleistungen", "Raum 13", "Innergemeinschaftlicher Erwerb", ""];
    expect(
      lexwareReverseCharge(
        names.map((n) => position(n, 1_000)),
        DATE,
      ),
    ).toEqual([]);
    expect(unknownLexwareReverseCharge(names.map((name) => ({ name })))).toEqual([]);
  });
});
