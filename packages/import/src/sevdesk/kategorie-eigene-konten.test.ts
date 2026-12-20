import { describe, expect, it } from "vitest";
import { sevAccountCategory, sevAccountNumbersOf, sevChartOf, sevSystemNumber } from "./kategorie.ts";

/*
 * #3629: Eigene Kategorien aus sevDesk (AccountingType mit hoher ID) haben weder `skr03` noch `skr04`, nur die Nummer unter
 * `accountingSystemNumber` im Kontenrahmen des sevDesk-Kontos. Paare aus einem Echtkonto mit SKR03 (Name in sevDesk → Nummer),
 * die SKR04-Nummern nach DATEV-Kontenrahmen 2026 (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175).
 */

const eigen = (number: string) => ({ skr03: null, skr04: null, number });
const kat = (number: string, chart: "SKR03" | "SKR04") => sevAccountCategory([sevAccountNumbersOf(eigen(number), chart)]);

describe("sevChartOf", () => {
  it("erkennt den Kontenrahmen an den Standardkonten, deren Nummer skr03 oder skr04 gleicht", () => {
    expect(sevChartOf([{ skr03: "4930", skr04: "6815", number: "4930" }, eigen("1705")])).toBe("SKR03");
    expect(sevChartOf([{ skr03: "4930", skr04: "6815", number: "6815" }, eigen("3560")])).toBe("SKR04");
  });

  it("bleibt offen ohne Standardkonto mit Nummer, bei gleichen Nummern und bei Widerspruch", () => {
    expect(sevChartOf([eigen("1705"), { skr03: "4930", skr04: "6815" }])).toBeNull();
    // Gleiche Nummer in beiden Kontenrahmen sagt nichts
    expect(sevChartOf([{ skr03: "4900", skr04: "4900", number: "4900" }])).toBeNull();
    expect(
      sevChartOf([
        { skr03: "4930", skr04: "6815", number: "4930" },
        { skr03: "4964", skr04: "6837", number: "6837" },
      ]),
    ).toBeNull();
    expect(sevChartOf([])).toBeNull();
  });
});

describe("sevSystemNumber", () => {
  it("liest die Nummer aus dem eingebetteten accountingSystemNumber, als Objekt oder Liste mit einem Eintrag", () => {
    expect(sevSystemNumber({ id: "1", objectName: "AccountingSystemNumber", number: "1705" })).toBe("1705");
    expect(sevSystemNumber([{ number: 1705 }])).toBe("1705");
    expect(sevSystemNumber([{ number: "1705" }, { number: "3560" }])).toBeNull();
    expect(sevSystemNumber({ id: "1", objectName: "AccountingSystemNumber" })).toBeNull();
    expect(sevSystemNumber({ number: " " })).toBeNull();
    expect(sevSystemNumber(null)).toBeNull();
  });
});

describe("sevAccountNumbersOf", () => {
  it("nimmt skr03 und skr04, wenn eine davon dasteht, sonst die Nummer im Kontenrahmen des sevDesk-Kontos", () => {
    expect(sevAccountNumbersOf({ skr03: "4930", skr04: null, number: "9999" }, "SKR04")).toEqual({ skr03: "4930", skr04: null });
    expect(sevAccountNumbersOf(eigen("1705"), "SKR03")).toEqual({ skr03: "1705", skr04: null });
    expect(sevAccountNumbersOf(eigen(" 3560 "), "SKR04")).toEqual({ skr03: null, skr04: "3560" });
    expect(sevAccountNumbersOf(eigen("1705"), null)).toEqual({ skr03: null, skr04: null });
    expect(sevAccountNumbersOf({ skr03: "", skr04: null, number: null }, "SKR03")).toEqual({ skr03: null, skr04: null });
  });
});

describe("sevAccountCategory: eigene Konten aus dem Echtkonto", () => {
  it.each([
    ["Darlehen", "1705", "3560", { art: "neutral", kontoart: "darlehen" }],
    ["Umsatzsteuer frühere Jahre", "1791", "3845", { art: "neutral", kontoart: "umsatzsteuer" }],
    ["Umsatzsteuer-Vorauszahlungen 1/11", "1781", "3830", { art: "neutral", kontoart: "sondervorauszahlung" }],
    ["Nachzahlungen zur Einkommensteuer", "1810", "2150", { art: "neutral", kontoart: "privat" }],
    ["Gewerbesteuer Vorjahre § 4 Abs. 5b", "2281", "7641", { art: "neutral", kontoart: "ertragsteuern" }],
    ["abzugsfähige Verspätungszuschläge", "4396", "6436", { art: "ausgabe", kategorie: "sonstiges" }],
    ["nicht abzugsfähige Verspätungszuschläge", "4397", "6437", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Zinsen § 233a AO nicht abzugsfähig", "2105", "7308", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Zinsen §§ 234 bis 237 AO", "2108", "7306", { art: "neutral", kontoart: "ertragsteuern" }],
    ["Sonstiger Betriebsbedarf", "4980", "6850", { art: "ausgabe", kategorie: "betriebsbedarf" }],
    ["Reparaturen BGA", "4805", "6470", { art: "ausgabe", kategorie: "reparatur" }],
    ["Berufsgenossenschaft", "4138", "6120", { art: "ausgabe", kategorie: "berufsgenossenschaft" }],
    // Die Nummer zählt, nicht der Name, den man in sevDesk frei vergibt: 4960 ist „Mieten für Einrichtungen“
    ["Versicherungsbeiträge", "4960", "6835", { art: "ausgabe", kategorie: "geraeteMiete" }],
    ["Geringwertige Wirtschaftsgüter", "480", "670", { art: "ausgabe", kategorie: "hardware" }],
    ["Sonstige BGA", "490", "690", { art: "anlage" }],
    ["Sonstige Transportmittel", "380", "560", { art: "anlage" }],
  ] as const)("„%s“ (SKR03 %s, SKR04 %s)", (_name, skr03, skr04, expected) => {
    expect(kat(skr03, "SKR03")).toMatchObject(expected);
    expect(kat(skr04, "SKR04")).toMatchObject(expected);
  });

  it.each([
    ["Benzin PKW", "4531"],
    ["Sonstige KFZ Kosten PKW", "4581"],
    ["Mobilfunk aus Miete", "3401"],
  ])("„%s“ (%s) ist kein Konto des DATEV-Kontenrahmens und bleibt nicht erkannt", (_name, number) => {
    expect(kat(number, "SKR03")).toBeNull();
  });

  it("ohne Kontenrahmen bleibt ein eigenes Konto nicht erkannt", () => {
    expect(sevAccountCategory([sevAccountNumbersOf(eigen("1705"), null)])).toBeNull();
  });
});

describe("sevAccountCategory: Nebenleistungen zu Steuern und Bewirtung (#3629)", () => {
  it.each([
    ["2103", "7303", "Steuerlich abzugsfähige andere Nebenleistungen zu Steuern"],
    ["2107", "7305", "Zinsaufwendungen § 233a AO abzugsfähig"],
    ["2111", "7311", "Zinsaufwendungen §§ 234 bis 237 AO abzugsfähig"],
    ["4396", "6436", "Steuerlich abzugsfähige Verspätungszuschläge und Zwangsgelder"],
  ] as const)("SKR03 %s / SKR04 %s ist Ausgabe „%s“", (skr03, skr04, name) => {
    expect(sevAccountCategory([{ skr03, skr04 }])).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
    expect(sevAccountCategory([{ skr04 }])).toEqual({ art: "ausgabe", kategorie: "sonstiges", name });
  });

  it.each([
    ["2102", "7302"],
    ["2104", "7304"],
    ["2105", "7308"],
    ["2108", "7306"],
    ["4397", "6437"],
  ] as const)("SKR03 %s / SKR04 %s ist nicht abziehbar, neutral wie die Ertragsteuern", (skr03, skr04) => {
    expect(sevAccountCategory([{ skr03, skr04 }])).toMatchObject({ art: "neutral", kontoart: "ertragsteuern" });
  });

  it("der nicht abzugsfähige Teil einer Bewirtung gehört zur Bewirtung", () => {
    expect(sevAccountCategory([{ skr03: "4654", skr04: "6644" }])).toMatchObject({ art: "ausgabe", kategorie: "bewirtung" });
  });
});
