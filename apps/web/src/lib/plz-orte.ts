import { plzProblem } from "@haben/core";

/**
 * Orte zur deutschen PLZ (#2393): Die Liste aus GeoNames (CC BY 4.0, https://download.geonames.org/export/zip/) kommt mit
 * dem Image, `scripts/plz-orte/erzeugen.ts` erzeugt sie neu. Ohne Netz: Der Vorschlag liest nur diese Liste, der Browser
 * ruft nichts nach außen auf. Sie ist ein Vorschlag, nichts weiter: Ein getippter Ort bleibt stehen, keiner wird
 * abgelehnt oder ersetzt.
 *
 * Die Liste (über 300 KB) lädt erst mit der ersten vollständigen PLZ als eigener Chunk, nicht mit jedem Formular, das
 * eine Anschrift hat; danach bleibt sie im Speicher.
 */
let orteZuPlzListe: Promise<ReadonlyMap<string, readonly string[]>> | undefined;

function liste(): Promise<ReadonlyMap<string, readonly string[]>> {
  orteZuPlzListe ??= import("./plz-orte-de.json").then(({ default: orte }) => new Map(Object.entries(orte)));
  return orteZuPlzListe;
}

/** Die Orte zu einer deutschen PLZ; leer, wenn die PLZ keine fünf Ziffern hat oder die Liste sie nicht kennt */
export async function orteZuPlz(plz: string): Promise<readonly string[]> {
  const wert = plz.trim();
  // Dieselbe Prüfung wie am Feld (plzProblem): erst eine vollständige deutsche PLZ schlägt vor und lädt die Liste
  if (wert === "" || plzProblem("DE", wert) !== null) return [];
  return (await liste()).get(wert) ?? [];
}
