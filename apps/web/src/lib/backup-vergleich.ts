/** Anfang der Meldung, mit der deploy/backup/aeltere-staende einen Test-Restore scheitern lässt (#858) */
const ABWEICHUNG = "Die laufende Hash-Kette passt nicht zu ";

export function vergleichWeichtAb(lauf: { message: string }): boolean {
  return lauf.message.startsWith(ABWEICHUNG);
}
