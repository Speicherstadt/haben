/* Hinweise bleiben am Import gespeichert und stehen in der Vorschau: je Quelle begrenzt, Zitate gekürzt */

/** So viele Hinweise zu Zeilen oder Umsätzen nennt ein Auszug einzeln; danach nur noch die Zahl */
export const FEHLERZEILEN_EINZELN = 100;

/** Text aus der Quelle für eine Meldung; ein vergessenes Anführungszeichen macht aus einer halben Datei eine Zelle */
export const kurz = (value: string) => (value.length > 100 ? `${value.slice(0, 100)}…` : value);

export const zitat = (value: string) => `„${kurz(value)}“`;

const weitereHinweise = (anzahl: number) => (anzahl === 1 ? "1 weiterer Hinweis zu dieser Datei." : `${anzahl} weitere Hinweise zu dieser Datei.`);

export function begrenzteHinweise(hinweise: string[], zusammengefasst: (weitere: number) => string = weitereHinweise): string[] {
  const einzeln = hinweise.slice(0, FEHLERZEILEN_EINZELN);
  const weitere = hinweise.length - einzeln.length;
  return weitere > 0 ? [...einzeln, zusammengefasst(weitere)] : einzeln;
}
