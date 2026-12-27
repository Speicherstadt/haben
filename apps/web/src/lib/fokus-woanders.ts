/**
 * Arbeitet man inzwischen außerhalb von `bereich`? Dann holt eine Aktion, die ihren Auslöser entfernt hat, den Fokus nicht
 * zurück. Auf body, <main> oder einem Dialog selbst ist er nur verloren, etwa in Safari nach einem Klick auf einen Knopf.
 */
export function fokusWoanders(bereich: Element | null): boolean {
  const aktiv = document.activeElement;
  return aktiv !== null && !aktiv.matches("body, main, dialog") && !bereich?.contains(aktiv);
}
