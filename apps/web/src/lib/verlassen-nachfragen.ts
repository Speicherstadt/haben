/**
 * Fragt Haben beim Verlassen einer Seite nach (#2550)? Nur mit Änderungen seit dem Öffnen und nur, wenn sich der Pfad
 * ändert: Suchparameter derselben Seite (Vorschau, Jahr, Hinweis nach dem Anlegen) verlieren nichts.
 */
export function verlassenNachfragen({ geaendert, von, nach }: { geaendert: boolean; von: string; nach: string }): boolean {
  return geaendert && von !== nach;
}
