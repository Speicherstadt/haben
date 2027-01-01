import { describe, expect, it } from "vitest";
import { paarweise } from "./test-kombinationen.ts";

const KONTENRAHMEN = ["SKR03", "SKR04"];
const VERSTEUERUNG = ["ist", "soll"];
const LEISTUNG = [null, "2026-09-01"];
const WEGE = ["Bank", "Kasse", "Ausbuchung zuerst"];
const ALLE = KONTENRAHMEN.flatMap((kontenrahmen) =>
  VERSTEUERUNG.flatMap((versteuerung) => LEISTUNG.flatMap((leistung) => WEGE.map((weg) => ({ kontenrahmen, versteuerung, leistung, weg })))),
);

describe("Auswahl von Kombinationen für Tests", () => {
  it("lässt jedes Paar von Werten vorkommen und braucht dafür höchstens ein Drittel der Fälle", () => {
    const auswahl = paarweise(ALLE, false);
    const felder = ["kontenrahmen", "versteuerung", "leistung", "weg"] as const;
    for (const fall of ALLE)
      for (const a of felder)
        for (const b of felder)
          expect(
            auswahl.some((f) => f[a] === fall[a] && f[b] === fall[b]),
            `${a}=${fall[a]}, ${b}=${fall[b]}`,
          ).toBe(true);
    expect(auswahl.length).toBeLessThanOrEqual(ALLE.length / 3);
  });

  it("nimmt alle, wenn es verlangt ist", () => {
    expect(paarweise(ALLE, true)).toEqual(ALLE);
  });

  it("lässt bei höchstens zwei Feldern und bei Fällen mit eigenen Werten nichts weg", () => {
    const zwei = KONTENRAHMEN.flatMap((kontenrahmen) => VERSTEUERUNG.map((versteuerung) => ({ kontenrahmen, versteuerung })));
    expect(paarweise(zwei, false)).toEqual(zwei);
    const eines = WEGE.map((weg) => ({ weg }));
    expect(paarweise(eines, false)).toEqual(eines);
    const eigene = [
      { name: "a", kontenrahmen: "SKR03", betrag: 1 },
      { name: "b", kontenrahmen: "SKR03", betrag: 1 },
    ];
    expect(paarweise(eigene, false)).toEqual(eigene);
    expect(paarweise([], false)).toEqual([]);
  });
});
