import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  abschnitte,
  BANK_WECHSEL_GRUPPE,
  BELEG_BUCHEN_GRUPPE,
  BELEG_WECHSEL_GRUPPE,
  type KuerzelGruppe,
  SUCHE_GRUPPE,
  TEXTFELD_GRUPPE,
  UEBERSICHT_GRUPPE,
} from "../lib/tastenkuerzel.ts";
import { KuerzelUebersicht } from "./TastenkuerzelDialog.tsx";

/*
 * Inhalt der Übersicht der Tastenkürzel (#2453) als Markup, mit den Gruppen, die eine Seite anmeldet. Öffnen mit `?`,
 * Esc und Fokus prüft e2e/befehlspalette.spec.ts.
 */
const markup = (...gruppen: KuerzelGruppe[]) => renderToStaticMarkup(createElement(KuerzelUebersicht, { gezeigt: abschnitte(gruppen) }));
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const hinweis = (...gruppen: KuerzelGruppe[]) => text(markup(...gruppen).match(/<p class="small muted">(.*?)<\/p>/)?.[1] ?? "");
const GLOBALE = [SUCHE_GRUPPE, UEBERSICHT_GRUPPE];

describe("Übersicht der Tastenkürzel (#2453)", () => {
  it("zeigt je Abschnitt eine Überschrift und nur die angemeldeten Kürzel", () => {
    const html = markup(BANK_WECHSEL_GRUPPE, ...GLOBALE);
    expect([...html.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map((treffer) => treffer[1])).toEqual(["Bankabgleich", "Global"]);
    expect(text(html)).toContain("nächster Umsatz");
    expect(text(html)).not.toContain("Beleg buchen");
    expect(text(html)).not.toContain("fett");
  });

  // Aus dem TDD-Review #2495: Ohne den Filter nennte der Hinweis Strg+Enter auf jeder Seite
  it("nennt im Hinweis Strg+Enter nur auf der Belegseite, sonst nur Strg+K", () => {
    expect(hinweis(BANK_WECHSEL_GRUPPE, ...GLOBALE)).toBe("Im Eingabefeld wirkt nur Strg K .");
    expect(hinweis(BELEG_WECHSEL_GRUPPE, BELEG_BUCHEN_GRUPPE, ...GLOBALE)).toBe("Im Eingabefeld wirken nur Strg Enter und Strg K .");
  });

  it("nimmt fett, kursiv und unterstrichen im Hinweis nur aus, wenn ein Textfeld mit F, K, U auf der Seite steht", () => {
    expect(hinweis(TEXTFELD_GRUPPE, ...GLOBALE)).toBe("Im Eingabefeld wirkt außer fett, kursiv und unterstrichen nur Strg K .");
  });
});
