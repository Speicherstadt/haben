import type { Notice } from "./use-action.ts";

/**
 * Arbeitet man inzwischen außerhalb von `bereich`? Dann holt eine Aktion, die ihren Auslöser entfernt hat, den Fokus nicht
 * zurück. Auf body, <main> oder einem Dialog selbst ist er nur verloren, etwa in Safari nach einem Klick auf einen Knopf.
 */
export function fokusWoanders(bereich: Element | null): boolean {
  const aktiv = document.activeElement;
  return aktiv !== null && !aktiv.matches("body, main, dialog") && !bereich?.contains(aktiv);
}

/**
 * Erfolg einer Aktion, nach der ihr Auslöser fehlt oder gesperrt bleibt: Der Fokus geht auf die Meldung, außer man arbeitet
 * inzwischen außerhalb von `weg`, dem, was mit der Aktion verschwindet
 */
export function meldungMitFokus(text: string, weg: Element | null): NonNullable<Notice> {
  return { tone: "ok", text, ...(!fokusWoanders(weg) && { fokus: true }) };
}
