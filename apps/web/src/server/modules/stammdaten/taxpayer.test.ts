import { describe, expect, it } from "vitest";
import { gewinnanteileSchema, taxpayerUebernahmeSchema } from "./taxpayer.ts";

const GBR = { bezeichnung: "Atelier Nord GbR", betrag: -1_200_000 };

describe("Geschätzte Gewinnanteile (#4219): Grenzen beim Speichern und in der Einstellungsdatei", () => {
  it("nimmt einen Verlust, bis zu zehn Zeilen und beim Speichern auch keine; Ränder der Bezeichnung fallen weg", () => {
    expect(gewinnanteileSchema.parse([])).toEqual([]);
    expect(gewinnanteileSchema.parse([{ ...GBR, bezeichnung: " Atelier Nord GbR " }])).toEqual([GBR]);
    expect(gewinnanteileSchema.parse(Array(10).fill({ ...GBR, betrag: 100_000_000_000 }))).toHaveLength(10);
  });

  it.each([
    ["elf Zeilen", Array(11).fill(GBR)],
    ["leere Bezeichnung", [{ ...GBR, bezeichnung: " " }]],
    ["zu lange Bezeichnung", [{ ...GBR, bezeichnung: "x".repeat(101) }]],
    ["Bruchteil eines Cents", [{ ...GBR, betrag: 0.5 }]],
    ["zu hoher Gewinn", [{ ...GBR, betrag: 100_000_000_001 }]],
    ["zu hoher Verlust", [{ ...GBR, betrag: -100_000_000_001 }]],
  ])("lehnt ab: %s", (_, zeilen) => {
    expect(gewinnanteileSchema.safeParse(zeilen).success).toBe(false);
    expect(taxpayerUebernahmeSchema.safeParse({ gewinnanteile: { jahr: 2026, zeilen } }).success).toBe(false);
  });

  it("eine Einstellungsdatei braucht ein Jahr und mindestens eine Zeile", () => {
    expect(taxpayerUebernahmeSchema.parse({ gewinnanteile: { jahr: 2026, zeilen: [GBR] } })).toEqual({ gewinnanteile: { jahr: 2026, zeilen: [GBR] } });
    for (const gewinnanteile of [{ jahr: 2026, zeilen: [] }, { jahr: 20260, zeilen: [GBR] }, { jahr: 2026.5, zeilen: [GBR] }, { zeilen: [GBR] }])
      expect(taxpayerUebernahmeSchema.safeParse({ gewinnanteile }).success).toBe(false);
  });
});
