import { describe, expect, it } from "vitest";
import { BELEGTEXT_VORLAGEN, belegtextProblem } from "./belegtexte.ts";

describe("Belegtext-Vorlagen", () => {
  it("führt stabile Slugs mit vollständigen DE- und EN-Standardtexten", () => {
    expect(BELEGTEXT_VORLAGEN.map(({ slug }) => slug)).toEqual([
      "rechnung.zahlung.ueberweisung",
      "rechnung.zahlung.bereits_bezahlt",
      "rechnung.zahlung.lastschrift",
      "rechnung.storno",
      "rechnung.korrektur",
      "rechnung.zahlung.keine",
      "rechnung.zahlung.skonto",
      "angebot.schlusssatz",
    ]);
    for (const vorlage of BELEGTEXT_VORLAGEN) {
      for (const sprache of ["de", "en"] as const) {
        expect(belegtextProblem(vorlage.standard[sprache], vorlage.slug, sprache)).toBeNull();
      }
    }
  });

  it("erfordert alle für den Slug vorgesehenen Platzhalter", () => {
    expect(belegtextProblem("Bitte {faellig} zahlen.", "rechnung.zahlung.ueberweisung", "de")).toBeNull();
    expect(belegtextProblem("Bitte zahlen.", "rechnung.zahlung.ueberweisung", "de")).toMatch(/\{faellig\} fehlt/);
    expect(belegtextProblem("Bitte {faellig} und {unbekannt} zahlen.", "rechnung.zahlung.ueberweisung", "de")).toMatch(/Unbekannter Platzhalter/);
    expect(belegtextProblem("{faellig} {faellig}", "rechnung.zahlung.ueberweisung", "de")).toBeNull();
  });

  it("weist unvollständige oder kaputte Platzhalter zurück", () => {
    expect(belegtextProblem("{betrag} am {einzugsdatum}", "rechnung.zahlung.lastschrift", "de")).toMatch(/\{iban\} fehlt/);
    expect(belegtextProblem("Text {kaputt", "rechnung.storno", "de")).toBe("Ungültiger Platzhalter.");
  });
});
