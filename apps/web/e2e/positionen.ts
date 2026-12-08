import type { Locator, Page } from "@playwright/test";

/*
 * Das einzeilige Pflichtfeld einer Position in Rechnung, Angebot, Auftragsbestätigung und wiederkehrender Rechnung (#2643):
 * „Bezeichnung Position N“. Das Feld darunter heißt „Beschreibung zu Position N“; die Belegerfassung hat eigene Helfer
 * (`beleg-positionen.ts`). Untergruppen tragen ihre Nummer mit Suffix („1a“, „3.1“).
 */

/** Das Bezeichnungsfeld der Position `nr` im Bereich (Seite oder Karte), genau diese Nummer: „1“ trifft nicht „10“ */
export const bezeichnungFeld = (bereich: Page | Locator, nr: number | string): Locator => bereich.getByLabel(`Bezeichnung Position ${nr}`, { exact: true });

/** Alle Bezeichnungsfelder, auch mit Untergruppe („2“, „2.1“, „1a“) */
export const alleBezeichnungsfelder = /^Bezeichnung Position \d+(\.\d+)?[a-z]?$/;
