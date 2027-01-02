import { describe, expect, it } from "vitest";
import { assetKindFromText } from "./assets.ts";

describe("Anlagenimport: Art Schutzrecht (#4680)", () => {
  it.each([
    "Schutzrecht",
    "Gewerbliche Schutzrechte",
    "Marke",
    "Markenrecht",
    "Patent",
    "Gebrauchsmuster",
    "Eingetragenes Design",
    "Patent für eine Maschine",
    "Markenrechte",
    "Wortmarke",
    "Bildmarke",
    "Markenzeichen",
    "Patente",
  ])("erkennt „%s“", (text) => {
    expect(assetKindFromText(text)).toBe("schutzrecht");
  });

  it.each([
    ["Marktstand", null],
    ["Designermöbel", "buero"],
    ["Pkw", "kfz"],
    ["Marke VW Pkw", "kfz"],
    ["Kfz Marke", null],
    ["Software-Patentrecherche", "edv"],
    ["Patentanwalt Büroausstattung", "buero"],
  ])("lässt „%s“ bei seiner Art", (text, art) => {
    expect(assetKindFromText(text)).toBe(art);
  });
});
