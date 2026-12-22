/* Wahl mehrerer Einträge im Feld (`MultiCombobox`) ohne React; ein Eintrag ist derselbe, wenn sein `key` derselbe ist */

export interface MultiEntry {
  key: string;
  label: string;
}

/** Was mit einem Eintrag geschah, für die Ansage des Screenreaders */
export type MultiChange = "added" | "removed" | "created";

export const isChosen = (value: readonly MultiEntry[], entry: MultiEntry) => value.some((chosen) => chosen.key === entry.key);

/** Schaltet einen Eintrag an oder aus; neu gewählte stehen hinten, so bleibt die Reihenfolge der Pillen beim Tippen ruhig */
export function toggleEntry(value: readonly MultiEntry[], entry: MultiEntry): MultiEntry[] {
  return isChosen(value, entry) ? value.filter((chosen) => chosen.key !== entry.key) : [...value, entry];
}
