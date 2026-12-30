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

  it("rechnet Teil- und Ganztag mit dem Landessatz des Jahres für Unternehmer", () => {
    // BMF 5.12.2025: Kopenhagen 50 €/75 €; keine Arbeitnehmerkürzung (BMF 23.12.2014, Rn. 12).
    expect(verpflegungBetrag(auslandsSaetze(2026, "Dänemark")!, "anreise")).toBe(5000);
    expect(verpflegungBetrag(auslandsSaetze(2026, "Dänemark")!, "ganztag")).toBe(7500);
    // BMF 3.12.2020: 39 €/58 €; dieselben Beträge gelten 2022 (BMF 27.9.2021).
    expect(verpflegungBetrag(auslandsSaetze(2021, "Dänemark")!, "anreise")).toBe(3900);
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

  // BMF-Schreiben vom 22. Dezember 2026, Übersicht ab 1. Januar 2027 (#3198), Zahlen aus dem PDF abgelesen
  it.each([
    ["Dänemark", 8000, 5300],
    ["Ägypten", 2600, 1700],
    ["Belgien", 3600, 2400],
    ["Island", 10400, 6900],
    ["Luxemburg", 5000, 3300],
    ["Schweiz – Bern", 8200, 5500],
    ["Schweiz – im Übrigen", 7000, 4700],
    ["Südafrika – Kapstadt", 3400, 2300],
    ["Vereinigte Staaten von Amerika (USA) – New York City", 8700, 5800],
    ["Zypern", 7000, 4700],
    // Nicht geändert (kein Fettdruck)
    ["Albanien", 3300, 2200],
    // Im Text zugeordnet: Philippinen, Trinidad und Tobago
    ["Mikronesien", 4100, 2800],
    ["Grenada", 6600, 4400],
  ])("2027: %s mit den Sätzen des Schreibens vom 22. Dezember 2026", (name, gross, klein) => {
    expect(auslandsSaetze(2027, name)).toEqual({
      name,
      gross,
      klein,
      quelle: "BMF-Schreiben vom 22. Dezember 2026, IV C 5 - S 2353/00094/008/010",
    });
  });

  it("2027 haben Frankreich, das Vereinigte Königreich, Griechenland und Saudi-Arabien nur noch einen Satz je Land", () => {
    const saetze = (land: string) =>
      auslandsorte(2027)
        .filter((ort) => ort.name.startsWith(land))
        .map((ort) => [ort.name, ort.gross, ort.klein]);
    expect(saetze("Frankreich")).toEqual([["Frankreich", 6600, 4400]]);
    expect(saetze("Vereinigtes Königreich")).toEqual([["Vereinigtes Königreich", 8600, 5700]]);
    expect(saetze("Griechenland")).toEqual([["Griechenland", 4700, 3200]]);
    expect(saetze("Saudi-Arabien")).toEqual([["Saudi-Arabien", 6000, 4000]]);
  });

  it("rechnet kein Jahr ohne Schreiben mit dem Vorjahr", () => {
    expect(AUSLANDSPAUSCHALEN_JAHRE).toEqual([2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);
    expect(auslandsorte(2019)).toEqual([]);
    expect(auslandsorte(2028)).toEqual([]);
    expect(auslandsSaetze(2028, "Dänemark")).toBeNull();
  });
});
