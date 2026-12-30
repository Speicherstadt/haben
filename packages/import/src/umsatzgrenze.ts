/*
 * Höchstzahl der Umsätze je Kontoauszugsdatei, für jedes Format. 100.000 sind rund 400 an jedem Bankarbeitstag eines Jahres,
 * das erreicht auch der Jahresauszug eines sehr aktiven Geschäftskontos nicht. Gemessen (Import mit Spaltenzuordnung,
 * PostgreSQL 16, 4 Kerne): 10.000 Umsätze 1,6 s, 50.000 7,8 s, 100.000 16,3 s; darüber wartet niemand mehr am Dialog.
 */
export const HOECHSTZAHL_UMSAETZE = 100_000;

/** Meldung zu einer Datei mit zu vielen Umsätzen, sonst null. Nach Zeiträumen teilen, damit die Dubletten-Erkennung gleiche Umsätze eines Tages zusammen sieht. */
export function umsatzgrenzeProblem(anzahl: number): string | null {
  if (anzahl <= HOECHSTZAHL_UMSAETZE) return null;
  const zahl = (n: number) => n.toLocaleString("de-DE");
  return `Die Datei enthält ${zahl(anzahl)} Umsätze, Haben übernimmt höchstens ${zahl(HOECHSTZAHL_UMSAETZE)} je Datei. Teile sie nach Zeiträumen auf, etwa mit einem Export je Quartal, und importiere die Teile nacheinander.`;
}
