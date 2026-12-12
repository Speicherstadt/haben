/**
 * Felder der Firmendaten, die eine Erklärung an das Finanzamt braucht, mit dem Namen über dem Feld in den Einstellungen.
 * Der Server nennt sie im Hinweis „In den Firmendaten fehlen …“, die Firmendaten springen damit ins Feld.
 */
export const FIRMENFELD = {
  name: "Name",
  anschrift: "Anschrift",
  bundesland: "Bundesland",
  steuernummer: "Steuernummer",
  einkunftsart: "Einkunftsart",
  taetigkeit: "Art des Betriebs",
} as const;
export type Firmenfeld = keyof typeof FIRMENFELD;

/** Aufzählung mit „und“ vor dem letzten Glied: „Name, Anschrift und Steuernummer“ */
export function aufzaehlung(teile: readonly string[]): string {
  return teile.length < 2 ? (teile[0] ?? "") : `${teile.slice(0, -1).join(", ")} und ${teile.at(-1)}`;
}
