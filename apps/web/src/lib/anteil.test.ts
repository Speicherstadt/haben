import { privatSatz } from "@haben/core";
import { describe, expect, it } from "vitest";
import { PRIVATANTEIL_FEHLER, anteilVorgabe, parseAnteil, privatSatzHinweis, privatanteilVorgabe } from "./anteil.ts";

describe("Anteil der Anteilseigner", () => {
  it("liest wie jedes Prozentfeld über parsePercent, ohne Kommazahl dazwischen (#1222)", () => {
    expect(parseAnteil("50")).toBe(5000);
    expect(parseAnteil("33,33 %")).toBe(3333);
    expect(parseAnteil("33.33")).toBe(3333);
    expect(parseAnteil("100")).toBe(10_000);
  });

  it("weist 0, mehr als 100 % und mehr als zwei Nachkommastellen zurück", () => {
    for (const text of ["0", "100,01", "33,333", "1e1", ""]) expect(parseAnteil(text), text).toBeNull();
  });
});

describe("Privatanteil am Beleg und in den Firmendaten", () => {
  it("liest 0 bis 100 mit bis zu zwei Nachkommastellen, auch mit „%“; leer ist 0 (#1221, #1222, #2623)", () => {
    for (const [text, anteil] of [
      ["20", 20],
      ["20 %", 20],
      ["", 0],
      ["100", 100],
      ["81,63", 81.63],
      ["81.6", 81.6],
      ["0,5", 0.5],
    ] as const)
      expect(anteilVorgabe(text), text).toBe(anteil);
  });

  it("setzt die Vorgabe der Kategorie als Text ein, ohne Vorgabe leer", () => {
    expect(privatanteilVorgabe({ telefon: 20 }, "telefon")).toBe("20");
    expect(privatanteilVorgabe({ telefon: 20 }, "buero")).toBe("");
    expect(privatanteilVorgabe({ internet: 0 }, "internet")).toBe("");
    // Zwei Nachkommastellen kommen mit Komma ins Feld, nicht als „81.63“ (#2623)
    expect(privatanteilVorgabe({ telefon: 81.63 }, "telefon")).toBe("81,63");
  });

  it("weist mehr als zwei Nachkommastellen, mehr als 100 und Negatives zurück", () => {
    for (const text of ["20,555", "101", "-5", "abc", "1.000"]) expect(anteilVorgabe(text), text).toBeNull();
    expect(PRIVATANTEIL_FEHLER).toBe("Privatanteil muss zwischen 0 und 100 liegen, mit höchstens zwei Nachkommastellen.");
  });
});

describe("Hinweis am Feld bei mehr als zwei Nachkommastellen (#2623)", () => {
  it("nennt das Ergebnis, bei Komma wie bei Punkt", () => {
    const hinweis = "Privatanteil darf höchstens zwei Nachkommastellen haben. Betrieblich 18,37 %, privat 81,63 %.";
    expect(privatSatzHinweis("81,6339")).toBe(hinweis);
    expect(privatSatzHinweis("81.6339")).toBe(hinweis);
    expect(privatSatzHinweis(" 81,6339 %")).toBe(hinweis);
    // „1.000“ sind drei Nachkommastellen, kein Tausenderpunkt
    expect(privatSatzHinweis("1.000")).toBe("Privatanteil darf höchstens zwei Nachkommastellen haben. Betrieblich 99 %, privat 1 %.");
  });

  it("rundet betrieblich auf, privat bleibt der Rest (#2623)", () => {
    // Kaufmännisch wären es betrieblich 13,33 und privat 86,67; die Festlegung im Issue verlangt 13,34 und 86,66
    expect(privatSatzHinweis("86,6667")).toBe("Privatanteil darf höchstens zwei Nachkommastellen haben. Betrieblich 13,34 %, privat 86,66 %.");
    // Ein exakt aufgehender Satz bleibt stehen, die Gleitkommazahl entscheidet nicht
    expect(privatSatzHinweis("81,6300")).toBe("Privatanteil darf höchstens zwei Nachkommastellen haben. Betrieblich 18,37 %, privat 81,63 %.");
  });

  it("nennt keine Zahl, die das Feld nicht annimmt: 99,9999 bleibt unter 100 % (#2623)", () => {
    const hinweis = privatSatzHinweis("99,9999");
    expect(hinweis).toBe("Privatanteil darf höchstens zwei Nachkommastellen haben. Betrieblich 0,01 %, privat 99,99 %.");
    const zahlen = [...(hinweis ?? "").matchAll(/(\d+(?:,\d+)?) %/g)].map((m) => m[1]!);
    expect(zahlen).toEqual(["0,01", "99,99"]);
    for (const zahl of zahlen) expect(privatSatz(zahl), zahl).not.toBeNull();
  });

  it("bleibt ohne Zahlen, wo der Rest 0 % oder 100 % wäre (#2623)", () => {
    const hinweis = privatSatzHinweis("0,0001");
    expect(hinweis).toBe("Privatanteil darf höchstens zwei Nachkommastellen haben und muss zwischen 0,01 und 99,99 liegen.");
    expect(privatSatzHinweis("100,0001")).toBe(hinweis);
  });

  it("schweigt bei zwei Stellen, bei Unlesbarem und bei leerem Feld", () => {
    for (const text of ["81,63", "81", "", "abc", "100"]) expect(privatSatzHinweis(text), text).toBeNull();
  });
});
