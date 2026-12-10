import { describe, expect, it } from "vitest";
import { AUSLANDSPAUSCHALEN_JAHRE, auslandsorte, auslandsSaetze } from "./auslandspauschalen.ts";
import { verpflegungBetrag } from "./pauschalen.ts";

// #676: Erwartete Werte aus den BMF-Schreiben selbst, nicht aus den JSON-Dateien
describe("Auslandspauschalen", () => {
  // BMF-Schreiben vom 5. Dezember 2025, Seite 2: ausdrücklich zugeordnete Staaten, nicht Luxemburg (63 €/42 €).
  it.each([
    { name: "Mikronesien", gross: 4100, klein: 2800 },
    { name: "Grenada", gross: 6600, klein: 4400 },
  ])("bietet $name mit dem ausdrücklich zugeordneten BMF-Satz an", ({ name, gross, klein }) => {
    expect(auslandsorte(2026).find((ort) => ort.name === name)).toEqual({ name, gross, klein });
    expect(auslandsSaetze(2026, name)).toMatchObject({ name, gross, klein });
  });

  it("rechnet das Beispiel des BMF-Schreibens: Kürzung vom vollen Satz des Landes, nicht vom Inland", () => {
    // Schreiben vom 5. Dezember 2025: Anreise nach Kopenhagen 50 €, Frühstück 20 % von 75 € = 15 €, bleiben 35 €
    expect(verpflegungBetrag(auslandsSaetze(2026, "Dänemark")!, "anreise", { fruehstueck: true })).toBe(3500);
    // Schreiben vom 3. Dezember 2020: 39 € − 20 % von 58 € = 27,40 €; dieselben Beträge gelten 2022 (BMF-Schreiben vom 27. September 2021)
    expect(verpflegungBetrag(auslandsSaetze(2021, "Dänemark")!, "anreise", { fruehstueck: true })).toBe(2740);
    expect(auslandsSaetze(2022, "Dänemark")).toMatchObject({ gross: 5800, klein: 3900, quelle: expect.stringContaining("27. September 2021") });
  });

  it("kennt Orte innerhalb eines Landes und je Jahr die Sätze des eigenen Schreibens", () => {
    expect(auslandsSaetze(2026, "Schweiz – Bern")).toMatchObject({ gross: 8200, klein: 5500 });
    expect(auslandsSaetze(2026, "Schweiz – im Übrigen")).toMatchObject({ gross: 7000, klein: 4700 });
    expect(auslandsSaetze(2026, "Vereinigte Staaten von Amerika (USA) – New York City")).toMatchObject({ gross: 6600, klein: 4400 });
    // Ein Land, das sich 2026 geändert hat (Fettdruck im Schreiben): Albanien 2025 27 €/18 €, 2026 33 €/22 €
    expect(auslandsSaetze(2025, "Albanien")).toMatchObject({ gross: 2700, klein: 1800 });
    expect(auslandsSaetze(2026, "Albanien")).toMatchObject({ gross: 3300, klein: 2200 });
    // Ein Land mit Orten hat keinen Satz für sich, ein entfallener Ort keinen mehr
    expect(auslandsSaetze(2026, "Schweiz")).toBeNull();
    expect(auslandsSaetze(2025, "China – Chengdu")).not.toBeNull();
    expect(auslandsSaetze(2026, "China – Chengdu")).toBeNull();
  });

  it("rechnet kein Jahr ohne Schreiben mit dem Vorjahr", () => {
    expect(AUSLANDSPAUSCHALEN_JAHRE).toEqual([2020, 2021, 2022, 2023, 2024, 2025, 2026]);
    expect(auslandsorte(2019)).toEqual([]);
    expect(auslandsorte(2027)).toEqual([]);
    expect(auslandsSaetze(2027, "Dänemark")).toBeNull();
  });
});
