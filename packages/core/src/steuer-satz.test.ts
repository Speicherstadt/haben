import { describe, expect, it } from "vitest";
import { steuerSatzHinweise, steuerWeichtVomSatzAb, toleranzFuer } from "./steuer-satz.ts";

/** formatTaxRate trennt Zahl und Zeichen mit einem geschützten Leerzeichen; fuer den Vergleich hier normalisieren */
const ohneNbsp = (text: string) => text.replace(/\u00a0/g, " ");

/*
 * Prüfung der Steuer je Satzzeile (#2790, Beispiel A aus #2485, Beträge erfunden): 51,39 € netto zu 19 % mit 9,76 €
 * Steuer und eine Gutschrift von 240,00 €, die der Beleg ohne Umsatzsteuer ausweist.
 */

/** Fall 1: die Gutschrift steht als eigene Zeile mit 0 % da — so ist es richtig */
const fall1 = [
  { taxRate: 1900 as const, net: 5_139, tax: 976 },
  { taxRate: 0 as const, net: -24_000, tax: 0 },
];

/** Fall 2: die Gutschrift wurde dem Satz der Hauptleistung zugeschlagen, die Steuer laut Rechnung liegt vor */
const fall2 = [{ taxRate: 1900 as const, net: -18_861, tax: 976 }];

/** Fall 3: wie Fall 2, aber die Steuer aus dem Netto gerechnet */
const fall3 = [{ taxRate: 1900 as const, net: -18_861, tax: -3_584 }];

describe("Steuer je Satzzeile gegen Netto × Satz (#2790)", () => {
  it("Fall 1 bleibt still: 19 % mit 9,76 € Steuer und 0 % mit −240,00 € passen", () => {
    expect(steuerWeichtVomSatzAb(fall1)).toEqual([]);
    expect(steuerSatzHinweise(fall1)).toEqual([]);
  });

  it("Fall 2 meldet den Satz: 9,76 € statt 35,84 € auf −188,61 €", () => {
    const [abweichung] = steuerWeichtVomSatzAb(fall2);
    expect(abweichung).toMatchObject({ taxRate: 1900, net: -18_861, tax: 976, erwartet: -3_584 });
    const [hinweis = ""] = steuerSatzHinweise(fall2);
    // Der Hinweis nennt den Satz und die beiden Beträge, dazu den Verdacht statt nur die Zahlen
    expect(ohneNbsp(hinweis)).toContain("19 %");
    expect(hinweis).toContain("9,76");
    expect(hinweis).toContain("35,84");
    expect(hinweis).toContain("ohne Umsatzsteuer");
    expect(hinweis).toContain("0 %");
  });

  it("nennt den Belegwert zuerst und den gerechneten zweiten ausdrücklich als gerechnet", () => {
    // Der Commit, der den Verdacht voranstellt, hängt an dieser Reihenfolge und an diesem Zusatz:
    // Wird sie gedreht, liest man den gerechneten Wert als Sollbetrag des Belegs.
    const [hinweis = ""] = steuerSatzHinweise(fall2);
    expect(hinweis.indexOf("ausgewiesen")).toBeLessThan(hinweis.indexOf("aus Netto"));
    expect(hinweis).toContain("der zweite Wert ist gerechnet, nicht vom Beleg");
  });

  it("schreibt eigene Sätze mit Komma statt mit Punkt", () => {
    const [hinweis = ""] = steuerSatzHinweise([{ taxRate: 550, net: 10_000, tax: 1_900 }]);
    expect(ohneNbsp(hinweis)).toContain("5,5 %");
    expect(hinweis).not.toContain("5.5 %");
  });

  it("nennt bei einer Fremdwährung deren Code statt €", () => {
    const [hinweis = ""] = steuerSatzHinweise(fall2, "USD");
    expect(ohneNbsp(hinweis)).toContain("9,76 USD");
    expect(ohneNbsp(hinweis)).toContain("-188,61 USD");
    expect(hinweis).not.toContain("€");
  });

  it("rät bei einer 0-%-Zeile nicht, sie als 0-%-Zeile zu erfassen", () => {
    const [hinweis = ""] = steuerSatzHinweise([{ taxRate: 0, net: 10_000, tax: 500 }]);
    expect(hinweis).toContain("richtigen Steuersatz");
    expect(hinweis).not.toContain("erfasse sie als eigene Zeile zu 0 %");
  });

  it("Fall 3 bleibt in der Zeile still: Netto × 19 % ergibt genau −35,84 € (der Rest zum Gesamt meldet ihn)", () => {
    expect(steuerWeichtVomSatzAb(fall3)).toEqual([]);
  });

  it("greift auch, wenn der Satz geraten wurde: 19 % Steuer auf einer 7-%-Zeile", () => {
    const [hinweis = ""] = steuerSatzHinweise([{ taxRate: 700, net: 10_000, tax: 1_900 }]);
    expect(ohneNbsp(hinweis)).toContain("7 %");
    expect(hinweis).toContain("19,00");
    expect(hinweis).toContain("7,00");
  });

  it("eine Abweichung innerhalb der Rundung je Zeile bleibt still", () => {
    // 100,00 € zu 19 % sind 19,00 €; ein Cent daneben ist Rundung
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_901 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_899 }])).toEqual([]);
    // 0,03 € zu 19 % runden auf 0,01 €; gedruckt steht oft 0,00 €
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 3, tax: 0 }])).toEqual([]);
  });

  it("zwei Cent Abweichung melden, einer nicht", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_902 }])).toHaveLength(1);
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 10_000, tax: 1_898 }])).toHaveLength(1);
  });

  it("eine Zeile mit Minus im Netto und Plus in der Steuer meldet", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: -18_861, tax: 976 }])).toHaveLength(1);
  });

  it("eine 0-%-Zeile ohne Steuer passt, mit Steuer meldet sie erst ab zwei Cent", () => {
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 0 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 1 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ taxRate: 0, net: -24_000, tax: 2 }])).toHaveLength(1);
  });

  it("jede abweichende Zeile bekommt ihren eigenen Hinweis", () => {
    expect(
      steuerSatzHinweise([
        { taxRate: 1900, net: 5_139, tax: 976 },
        { taxRate: 700, net: 10_000, tax: 1_900 },
      ]),
    ).toHaveLength(1);
  });

  it("zwei abweichende Zeilen ergeben zwei Hinweise, nicht einen", () => {
    // Ohne diesen Eingang unterscheidet der Test oben „ein Hinweis je Abweichung" nicht von „höchstens ein Hinweis".
    const hinweise = steuerSatzHinweise([
      { taxRate: 1900, net: -18_861, tax: 976 },
      { taxRate: 700, net: 10_000, tax: 1_900 },
    ]);
    expect(hinweise).toHaveLength(2);
    expect(ohneNbsp(hinweise[0] ?? "")).toContain("19 %");
    expect(ohneNbsp(hinweise[1] ?? "")).toContain("7 %");
  });

  it("rechnet Haben die Steuer selbst, gibt es nichts zu vergleichen", () => {
    // Acht Positionen zu 0,52 € brutto bei 19 %: 3,52 € netto, 0,64 € Steuer, Netto × Satz sind 0,67 €. Ohne Belegwert
    // vergliche die Prüfung Haben mit Haben und meldete die eigene Rundung.
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 352, tax: 64, anzahl: 8, ausBeleg: false }])).toEqual([]);
    expect(steuerSatzHinweise([{ taxRate: 1900, net: 352, tax: 64, anzahl: 8, ausBeleg: false }])).toEqual([]);
  });

  it("bei belegter Steuer wächst die Toleranz mit der Zahl der Positionen", () => {
    const zeile = { taxRate: 1900, net: 352, tax: 64, ausBeleg: true };
    // Drei Cent Abweichung: bei acht Positionen Rundung der Kasse, bei einer ein Befund
    expect(steuerWeichtVomSatzAb([{ ...zeile, anzahl: 8 }])).toEqual([]);
    expect(steuerWeichtVomSatzAb([{ ...zeile, anzahl: 1 }])).toHaveLength(1);
    // Zehn Zeilen zu 0,99 € brutto bei 7 %: 9,25 € netto, die Kasse weist 0,60 € Steuer aus, gerechnet sind 0,65 €
    expect(steuerWeichtVomSatzAb([{ taxRate: 700, net: 925, tax: 60, anzahl: 10, ausBeleg: true }])).toEqual([]);
    // Fünfzehn Cent daneben ist keine Rundung mehr
    expect(steuerWeichtVomSatzAb([{ taxRate: 700, net: 925, tax: 50, anzahl: 10, ausBeleg: true }])).toHaveLength(1);
  });

  it("ein Bon, der die Steuer je Position aus dem Brutto rundet, bleibt still", () => {
    // 24 Positionen zu 1,16 € brutto bei 19 %: je 0,19 € Steuer (0,1852 € gerundet) und 0,97 € netto als Rest. Ausgewiesen
    // sind 4,56 €, aus 23,28 € netto wären es 4,42 €. Der Rundungsfehler je Position wirkt in der Steuer und über das
    // Netto noch einmal mit dem Satz: bis 0,5 × 1,19 Cent je Position, hier 14 Cent
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 2_328, tax: 456, anzahl: 24, ausBeleg: true }])).toEqual([]);
    // Ein Cent mehr ist keine Rundung mehr
    expect(steuerWeichtVomSatzAb([{ taxRate: 1900, net: 2_328, tax: 457, anzahl: 24, ausBeleg: true }])).toHaveLength(1);
  });

  it("die Toleranz bleibt bei einer Position bei einem Cent", () => {
    expect(toleranzFuer(1)).toBe(1);
    expect(toleranzFuer(2)).toBe(2);
    expect(toleranzFuer(8)).toBe(5);
    expect(toleranzFuer(10)).toBe(6);
  });
});
