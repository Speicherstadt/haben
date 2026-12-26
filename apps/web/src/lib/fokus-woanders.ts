/**
 * Arbeitet man inzwischen außerhalb von `bereich`? Dann holt eine Aktion, die ihren Auslöser entfernt hat, den Fokus nicht
 * zurück. Auf body und, in Safari nach einem Klick auf einen Knopf, auf <main> ist er nur verloren.
 */
export function fokusWoanders(bereich: Element | null): boolean {
  const aktiv = document.activeElement;
  return aktiv !== null && !aktiv.matches("body, main") && !bereich?.contains(aktiv);
}
