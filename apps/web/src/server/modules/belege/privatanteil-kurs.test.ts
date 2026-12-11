import { describe, expect, it } from "vitest";
import { positionenInEuro } from "./positionen-in-euro.ts";
import type { Belegposition } from "./positionen.ts";

const zeile = (position: number, category: string, originalNet: number, parentId: number | null = null): Belegposition => ({
  position,
  category,
  originalNet,
  parentId,
  taxRate: 1900,
  net: 0,
  tax: 0,
  description: "",
  ownAccountId: null,
});
const satz = (net: number, tax: number, originalNet: number, originalTax: number) => ({
  net,
  tax,
  originalNet,
  originalTax,
  taxRate: 1900,
  vorsteuerAnteil: null,
});

describe("Eurobeträge der Entnahme bei einem späteren Kurs", () => {
  it.each([1, -1])("rechnet einen festen Privatbetrag über sein Brutto um (Vorzeichen %i)", (v) => {
    const neu = positionenInEuro([zeile(1, "telefon", v * 8766), zeile(2, "privatentnahme", v * 1234, 1)], [satz(v * 8000, v * 1520, v * 10000, v * 1900)]);
    // 14,68 von 119,00 USD brutto entsprechen 11,74 € brutto und 1,88 € Steuer.
    expect(neu.map(({ net, tax }) => [net, tax])).toEqual([
      [v * 7014, v * 1332],
      [v * 986, v * 188],
    ]);
  });

  it("verteilt eine Entnahme ohne Verweis auch bei erkennbarem Prozentsatz nach Netto", () => {
    const neu = positionenInEuro([zeile(1, "telefon", 379), zeile(2, "privatentnahme", 252)], [satz(574, 109, 631, 120)]);
    expect(neu.map(({ net, tax, parentId }) => [net, tax, parentId])).toEqual([
      [345, 66, null],
      [229, 43, null],
    ]);
  });

  it("bezieht einen Privatanteil nur auf seine Ausgangsposition desselben Satzes", () => {
    const neu = positionenInEuro([zeile(1, "telefon", 301), zeile(2, "internet", 502), zeile(3, "privatentnahme", 201, 1)], [satz(912, 172, 1004, 190)]);
    expect(neu.map(({ net, tax }) => [net, tax])).toEqual([
      [273, 52],
      [456, 86],
      [183, 34],
    ]);
  });
});
