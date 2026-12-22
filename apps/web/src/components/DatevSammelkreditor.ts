import { parsePersonenkonto } from "@haben/core";

/**
 * Welcher Sammelkreditor (#1439) beim Speichern der Karte DATEV-Export zum Server geht. Ohne Personenkonten keiner
 * (undefined = unverändert): Das Feld ist dann ausgeblendet, und ein getippter Wert soll keine Nummer freihalten. Sonst
 * die getippte Nummer, leer null, bei ungültiger Eingabe die gespeicherte; den Fehler meldet die Prüfung am Feld.
 */
export function sammelkreditorZumSpeichern(ab: number | null, eingabe: string, gespeichert: number | null): number | null | undefined {
  if (ab === null) return undefined;
  const kreditor = parsePersonenkonto("kreditor", eingabe);
  return kreditor.ok ? kreditor.value : gespeichert;
}
