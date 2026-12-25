import { describe, expect, it } from "vitest";
import { dateiAnzahl, auswahlText } from "./lastschrift-auswahl.ts";

const wahl = (core: number, b2b = 0) => [
  ...Array.from({ length: core }, () => ({ scheme: "CORE" as const })),
  ...Array.from({ length: b2b }, () => ({ scheme: "B2B" as const })),
];

describe("Auswahlzeile unter Lastschriften (#2636)", () => {
  it("zählt die Dateien: CORE und B2B getrennt, je höchstens 500", () => {
    expect([wahl(0), wahl(500), wahl(501), wahl(1, 1), wahl(1_000, 501)].map(dateiAnzahl)).toEqual([0, 1, 2, 2, 4]);
  });

  it("nennt Anzahl und Summe, mehrere Dateien und Ausgeblendetes nur, wenn es sie gibt", () => {
    expect(auswahlText(wahl(1), 29_750, 0)).toMatch(/^1 ausgewählt · 297,50\s€$/);
    expect(auswahlText(wahl(1_000, 1), 100, 1_200)).toMatch(/^1\.001 ausgewählt · 1,00\s€ · 3 Dateien · 1\.200 ausgeblendet, nicht dabei$/);
  });
});
