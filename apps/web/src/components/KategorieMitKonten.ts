import type { CategoryChoice } from "./CategoryCombobox.tsx";
import type { OwnAccountChoice } from "./EigenesKontoWahl.tsx";
import { gruppeVon, kategorieRang } from "./KategorieGruppen.ts";

/** Wert eines eigenen Kontos in der Auswahl; Kategorien haben Werte ohne Doppelpunkt */
const KONTO = "konto:";

/**
 * Kategorien mit den eigenen Konten (#270) als eigene Einträge direkt unter ihrer Elternkategorie, etwa „Telefon:
 * Mobilfunk (4926)“ unter „Telefon (4920)“. Ein archiviertes Konto steht nur da, wenn es gewählt ist.
 */
export function kategorienMitKonten(categories: readonly CategoryChoice[], accounts: readonly OwnAccountChoice[], gewaehlt: string): CategoryChoice[] {
  const sortiert = [...categories].sort((a, b) => kategorieRang(a.value) - kategorieRang(b.value));
  return sortiert.flatMap((c) => [
    c,
    ...accounts
      .filter((a) => a.parentCategory === c.value && (!a.archived || a.id === gewaehlt))
      .map((a) => ({ value: `${KONTO}${a.id}`, label: `${a.name} (${a.account})${a.archived ? " (archiviert)" : ""}`, eingerueckt: true })),
  ]);
}

/** Was in der Auswahl gewählt ist: das eigene Konto, sonst die Kategorie */
export const wahlWert = (category: string, ownAccountId: string): string => (ownAccountId ? `${KONTO}${ownAccountId}` : category);

/** Kategorie und eigenes Konto zu einem gewählten Eintrag; ein Konto bringt seine Elternkategorie mit */
export function ausWahl(value: string, accounts: readonly OwnAccountChoice[]): { category: string; ownAccountId: string } {
  if (!value.startsWith(KONTO)) return { category: value, ownAccountId: "" };
  const konto = accounts.find((a) => a.id === value.slice(KONTO.length));
  return konto ? { category: konto.parentCategory, ownAccountId: konto.id } : { category: "", ownAccountId: "" };
}

/** Zeile unter einem Treffer: bei einer Kategorie ihre Gruppe, bei einem eigenen Konto die Kategorie, zu der es gehört */
export function gruppeMitKonten(categories: readonly CategoryChoice[], accounts: readonly OwnAccountChoice[]): (value: string) => string {
  return (value) => {
    if (!value.startsWith(KONTO)) return gruppeVon(value);
    const eltern = accounts.find((a) => a.id === value.slice(KONTO.length))?.parentCategory;
    const label = categories.find((c) => c.value === eltern)?.label;
    return label ? `Eigenes Konto zu ${label}` : "Eigenes Konto";
  };
}
