import { describe, expect, it } from "vitest";
import { belegeMitRandspalte, briefpapierRaender, raenderFehler } from "./briefpapier-raender.ts";
import { DEFAULT_DESIGN, designWithDefaults, letterheadDesignInputSchema } from "./letterhead-design.ts";

const wahl = (links: number | null, rechts: number | null) => ({ backgroundMarginLeft: links, backgroundMarginRight: rechts });

describe("Ränder neben dem Briefpapier (#665)", () => {
  it("ohne Angabe gilt der Satzspiegel des Layouts, auch bei Gestaltung von vor #665", () => {
    expect(briefpapierRaender(wahl(null, null))).toBeNull();
    expect(briefpapierRaender({})).toBeNull();
    expect(designWithDefaults({})).toMatchObject(wahl(null, null));
  });

  it("eine Seite allein lässt die andere bei 25 mm links und 20 mm rechts", () => {
    expect(briefpapierRaender(wahl(null, 55))).toEqual({ links: 25, rechts: 55 });
    expect(briefpapierRaender(wahl(60, null))).toEqual({ links: 60, rechts: 20 });
    expect(briefpapierRaender(wahl(15, 45))).toEqual({ links: 15, rechts: 45 });
  });

  it("Grenzen: je Rand mindestens 10 mm, dazwischen mindestens 125 mm", () => {
    for (const passt of [wahl(10, 10), wahl(25, 60), wahl(null, 60), wahl(65, null), wahl(10, 75)]) {
      expect(raenderFehler(passt)).toEqual({ links: null, rechts: null });
      expect(briefpapierRaender(passt)).not.toBeNull();
    }
    expect(raenderFehler(wahl(9, 0))).toEqual({ links: expect.stringContaining("mindestens 10 mm"), rechts: expect.stringContaining("mindestens 10 mm") });
    expect(raenderFehler(wahl(null, 61))).toEqual({ links: null, rechts: expect.stringContaining("höchstens 60 mm") });
    expect(raenderFehler(wahl(66, null))).toEqual({ links: expect.stringContaining("höchstens 65 mm"), rechts: null });
  });

  it("zu wenig Breite meldet der größere Rand, der andere bleibt ohne Fehler", () => {
    expect(raenderFehler(wahl(20, 70))).toEqual({ links: null, rechts: expect.stringContaining("höchstens 65 mm") });
    expect(raenderFehler(wahl(70, 20))).toEqual({ links: expect.stringContaining("höchstens 65 mm"), rechts: null });
    // Neben 80 mm ginge rechts nur noch weniger als der kleinste Rand: Beide sind zu breit
    expect(raenderFehler(wahl(80, 80))).toEqual({ links: expect.stringContaining("höchstens 75 mm"), rechts: expect.stringContaining("höchstens 75 mm") });
  });

  it("Unzulässiges setzt nie ein Blatt: Es gilt der Satzspiegel des Layouts", () => {
    for (const unzulaessig of [wahl(5, null), wahl(null, 61), wahl(70, 70)]) expect(briefpapierRaender(unzulaessig)).toBeNull();
  });

  it("die Eingabe nimmt nur ganze Millimeter und null", () => {
    const gueltig = (eingabe: object) => letterheadDesignInputSchema.safeParse(eingabe).success;
    expect(gueltig(wahl(null, 55))).toBe(true);
    expect(gueltig({ backgroundMarginRight: 55.5 })).toBe(false);
    expect(gueltig({ backgroundMarginRight: "55" })).toBe(false);
    expect(gueltig({ backgroundMarginRight: -1 })).toBe(false);
    expect(gueltig({ backgroundMarginRight: 1000 })).toBe(false);
  });

  it("breiter als das Blatt: Die Eingabe nimmt es beim Tippen an, gespeichert wird es nicht", () => {
    expect(letterheadDesignInputSchema.safeParse(wahl(null, 211)).success).toBe(true);
    expect(raenderFehler(wahl(null, 211)).rechts).toContain("höchstens 60 mm");
    expect(briefpapierRaender(wahl(null, 211))).toBeNull();
  });

  it("nennt die Belegarten, deren Layout die Angaben in eine Randspalte setzt", () => {
    expect(belegeMitRandspalte(DEFAULT_DESIGN)).toEqual([]);
    const layouts = {
      ...DEFAULT_DESIGN.layouts,
      rechnung: { kind: "eingebaut" as const, id: "elegant" },
      angebot: { kind: "eingebaut" as const, id: "atelier" },
    };
    expect(belegeMitRandspalte({ layouts, layoutOptions: {} })).toEqual(["rechnung"]);
    expect(belegeMitRandspalte({ layouts, layoutOptions: { elegant: { fuss: "unten" }, atelier: { fuss: "rechts" } } })).toEqual(["angebot"]);
    expect(belegeMitRandspalte({ layouts: { ...layouts, rechnung: { kind: "eigen", id: "x" } }, layoutOptions: {} })).toEqual([]);
  });
});
