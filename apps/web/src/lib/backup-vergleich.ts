/**
 * Meldungen, mit denen deploy/backup/aeltere-staende und pruefen einen Test-Restore scheitern lassen (#858): Die Kette
 * weicht von einem älteren Stand ab, oder ein Prüfwert bzw. die Prüfung im Dump fehlt, obwohl ältere Stände ihn haben.
 */
const VERGLEICH = /^Die laufende Hash-Kette passt nicht zu |, ältere Stände haben (ihn|einen Prüfwert)\.$/;

export function vergleichWeichtAb(lauf: { message: string }): boolean {
  return VERGLEICH.test(lauf.message);
}
