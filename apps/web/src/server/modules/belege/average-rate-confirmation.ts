import { isCustomRate, leistungsdatum, type BasisPoints } from "@haben/core";

/*
 * Bestätigung § 24 am Beleg (#696): Die Spalte average_tax_rate_applies sagt nur ja oder nein, nicht für welchen Satz. Damit
 * ein Haken für 7,8 % nicht auch 20 % freigibt, hält der Server ihn nur, solange er zum eigenen Satz des Belegs passt.
 */

export interface ConfirmationState {
  applies: boolean;
  rates: readonly BasisPoints[];
  /** Tag der Leistung (taxRateDate), nach dem sich der eigene Satz richtet */
  date: string;
  reverseCharge: string | null;
}

const customRate = (state: ConfirmationState) => state.rates.find((rate) => isCustomRate(rate, state.date, Boolean(state.reverseCharge))) ?? null;

/**
 * Der Haken nach einer Änderung. Nennt die Eingabe den bestätigten Satz (`forRate`, das Formular), gilt er nur für ihn.
 * Sonst bleibt ein gespeicherter Haken nur, solange der eigene Satz derselbe ist; ein neu gesetzter gilt. Ohne eigenen Satz
 * gibt es keinen Haken.
 */
export function confirmationAfterChange(previous: ConfirmationState, next: ConfirmationState & { forRate?: BasisPoints | null }): boolean {
  const rate = customRate(next);
  if (!next.applies || rate === null) return false;
  if (next.forRate != null) return next.forRate === rate;
  return !previous.applies || customRate(previous) === rate;
}

/** Tag, nach dem sich die Vorgaben des Steuersatzes richten (#696): der Tag der Leistung, ohne Belegdatum heute */
export const taxRateDate = (doc: { documentDate: string | null; serviceFrom: string | null; serviceTo: string | null }, todayIso: string): string =>
  leistungsdatum({ belegdatum: doc.documentDate ?? todayIso, leistungVon: doc.serviceFrom, leistungBis: doc.serviceTo });
