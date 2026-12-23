import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KategorieHinweis, PositionsHinweis } from "./-beleg-kategorie-hinweis.tsx";
import { neuePosition } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// Begründung der Kategorie an der Position (#3636): wie oft die gleiche Beschreibung bisher so gebucht wurde
describe("Hinweis zur Kategorie einer Position (#3636)", () => {
  const position = (description: string, category: "" | "werbung" | "fremdleistung" = "") => ({ ...neuePosition([], 1900), description, category });
  const formular = (positionen: ReturnType<typeof position>[], over: Partial<DocumentFormState> = {}) =>
    ({ positionen, readOnly: false, foreign: false, abrechnung: null, reverseCharge: null, updatePosition: () => {}, ...over }) as unknown as DocumentFormState;
  const daten = (count: number, total: number) =>
    ({
      categories: [
        { value: "werbung", label: "Werbung (4600)" },
        { value: "fremdleistung", label: "Fremdleistungen (3100)" },
      ],
      privateShares: {},
      categoryHint: { category: "fremdleistung", count: 5, total: 5, last: "2026-11-03T09:00:00.000Z" },
      positionHints: { anzeigengebühr: { category: "werbung", count, total, last: "2026-11-03T09:00:00.000Z" } },
    }) as unknown as Detail;
  const text = (element: ReactElement) => renderToStaticMarkup(element).replace(/<[^>]*>/g, "");
  const anPosition = (p: ReturnType<typeof position>, over: Partial<DocumentFormState> = {}, data = daten(5, 5)) =>
    text(createElement(PositionsHinweis, { f: formular([p], over), data, p, nummer: 1 }));

  it("nennt Anzahl, Kategorie und letzte Buchung, auch mit anderem Monat in der Beschreibung", () => {
    expect(anPosition(position("Anzeigengebühr 12/2026", "werbung"))).toBe("Gleiche Beschreibung bisher 5× als Werbung (4600) gebucht, zuletzt am 03.11.2026.");
    expect(anPosition(position("Anzeigengebühr", "werbung"), {}, daten(4, 5))).toContain("bisher in 4 von 5 Positionen als Werbung (4600)");
  });

  it("„übernehmen“ steht da, solange die Position eine andere oder keine Kategorie hat", () => {
    expect(anPosition(position("Anzeigengebühr"))).toContain("übernehmen");
    expect(anPosition(position("Anzeigengebühr", "fremdleistung"))).toContain("übernehmen");
    expect(anPosition(position("Anzeigengebühr", "werbung"))).not.toContain("übernehmen");
  });

  it("steht nicht ohne frühere Position, an einem gebuchten Beleg und wo nur eine Kategorie geht", () => {
    expect(anPosition(position("Versand"))).toBe("");
    expect(anPosition(position(""))).toBe("");
    expect(anPosition(position("Anzeigengebühr"), { readOnly: true })).toBe("");
    expect(anPosition(position("Anzeigengebühr"), { foreign: true })).toBe("");
    expect(anPosition(position("Anzeigengebühr"), { reverseCharge: "ig_erwerb" })).toBe("");
    expect(anPosition(position("Anzeigengebühr"), { abrechnung: {} as DocumentFormState["abrechnung"] })).toBe("");
  });

  it("eine Beschreibung, die wie eine Eigenschaft jedes Objekts heißt, ist kein Vorschlag", () => {
    expect(anPosition(position("Constructor"))).toBe("");
  });

  it("die Kategorie des Lieferanten gilt nur für Positionen ohne eigenen Vorschlag", () => {
    const amBeleg = (positionen: ReturnType<typeof position>[], over: Partial<DocumentFormState> = {}) =>
      text(createElement(KategorieHinweis, { f: formular(positionen, over), data: daten(5, 5) }));
    expect(amBeleg([position("Anzeigengebühr"), position("Versand")])).toContain("für Positionen ohne Kategorie übernehmen");
    expect(amBeleg([position("Anzeigengebühr")])).not.toContain("übernehmen");
    expect(amBeleg([position("Anzeigengebühr")], { foreign: true })).toContain("für Positionen ohne Kategorie übernehmen");
  });
});
