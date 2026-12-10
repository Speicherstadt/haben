import { afterEach, describe, expect, it, vi } from "vitest";
import { orteZuPlz } from "./plz-orte.ts";

describe("Orte zur deutschen PLZ", () => {
  afterEach(() => vi.restoreAllMocks());

  it("nennt die Orte einer bekannten PLZ, ohne das Netz zu fragen", async () => {
    // Der ausgehende Aufruf wäre der Fehler: Nichts in der Suche fragt nach außen (#2393)
    vi.stubGlobal("fetch", () => {
      throw new Error("Der Ort-Vorschlag fragt nicht nach außen.");
    });
    expect(await orteZuPlz("01945")).toContain("Guteborn");
    expect(await orteZuPlz("80331")).toEqual(["München"]);
    expect(await orteZuPlz("10115")).toEqual(["Berlin"]);
    // Ohne Genauigkeit in GeoNames, aber der einzige Ort der PLZ (#2393)
    expect(await orteZuPlz("14467")).toEqual(["Potsdam"]);
    // Getrimmt wie plzProblem
    expect(await orteZuPlz(" 10115 ")).toEqual(["Berlin"]);
  });

  it.each([
    ["09669", "Frankenberg/Sachsen"],
    ["09350", "Lichtenstein/Sachsen"],
    ["09376", "Oelsnitz/Erzgebirge"],
    ["09380", "Thalheim/Erzgebirge"],
    ["02730", "Ebersbach/Sachsen"],
    ["04931", "Mühlberg (Elbe)"],
  ])("kennt %s %s, obwohl GeoNames dort keine Genauigkeit führt (#2393)", async (plz, ort) => {
    expect(await orteZuPlz(plz)).toEqual([ort]);
  });

  it("schlägt für die PLZ einer Firma keine Firma vor", async () => {
    expect(await orteZuPlz("04350")).toEqual([]);
  });

  it.each([
    ["", "leer"],
    ["930", "unvollständig"],
    ["9304A", "kein Ziffernfeld"],
    ["01999", "unbekannt"],
  ])("schlägt bei %p (%s) nichts vor", async (plz) => {
    expect(await orteZuPlz(plz)).toEqual([]);
  });

  it("liest dieselben PLZ wie plzProblem: fünf Ziffern, sonst nichts", async () => {
    // Die britische Form ist keine deutsche PLZ
    expect(await orteZuPlz("SW1A 1AA")).toEqual([]);
  });
});
