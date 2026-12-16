import { describe, expect, it } from "vitest";
import { DAUER_AUSNAHMEN, DAUER_GRENZE, dauernJeProjekt, grenzeFuer, zusammenfassung } from "../../e2e/dauern.ts";
import { DURCHLAEUFE, HAUPTPROJEKTE } from "../../e2e/durchlaeufe.ts";

// Wächter über die Dauer je E2E-Projekt (e2e/dauer-reporter.ts)
describe("dauernJeProjekt", () => {
  it("misst vom Beginn des ersten bis zum Ende des letzten Tests, auch wenn Tests anderer Projekte dazwischen liegen", () => {
    const dauern = dauernJeProjekt([
      { projekt: "gmbh", beginn: 10_000, dauer: 5_000 },
      { projekt: "rechnungen", beginn: 0, dauer: 1_000 },
      { projekt: "gmbh", beginn: 1_000, dauer: 2_000 },
      { projekt: "gmbh", beginn: 300_000, dauer: 61_400 },
    ]);
    expect(dauern).toEqual([
      { projekt: "gmbh", sekunden: 360, grenze: grenzeFuer("gmbh") },
      { projekt: "rechnungen", sekunden: 1, grenze: DAUER_GRENZE },
    ]);
  });

  it("nimmt die Ausnahme eines Projekts, sonst die allgemeine Grenze", () => {
    expect(grenzeFuer("belege-steuern-belege")).toBe(DAUER_AUSNAHMEN["belege-steuern-belege"]);
    expect(grenzeFuer("betriebe")).toBe(DAUER_GRENZE);
  });
});

describe("DAUER_AUSNAHMEN", () => {
  it("nennt nur bestehende Projekte und liegt über der allgemeinen Grenze", () => {
    const projekte = new Set<string>([...HAUPTPROJEKTE, ...Object.keys(DURCHLAEUFE)]);
    for (const [projekt, grenze] of Object.entries(DAUER_AUSNAHMEN)) {
      expect(projekte.has(projekt), projekt).toBe(true);
      expect(grenze, projekt).toBeGreaterThan(DAUER_GRENZE);
    }
  });
});

describe("zusammenfassung", () => {
  it("markiert Projekte über ihrer Grenze", () => {
    const text = zusammenfassung([
      { projekt: "gmbh", sekunden: 500, grenze: 430 },
      { projekt: "ek", sekunden: 40, grenze: 240 },
    ]);
    expect(text).toContain("| ❌ gmbh | 500 s | 430 s |");
    expect(text).toContain("| ek | 40 s | 240 s |");
  });
});
