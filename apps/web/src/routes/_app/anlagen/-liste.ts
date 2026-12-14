import { formatEuro, type PrivateUse } from "@haben/core";

/** Was die Liste der Anlagen von einer Anlage braucht (listAssets) */
export interface ListenAnlage {
  /** Zeile des Plans im Jahr, null ohne AfA */
  year: unknown;
  closing: number | null;
  privateUse: PrivateUse | null;
  privateUseYear: { months: number[]; withdrawal: number; vat: number } | null;
}

/**
 * Anlagen des Jahres: mit AfA, mit Buchwert oder privat genutzt. Ein Fahrrad nach dem Ende der AfA hat noch
 * Umsatzsteuer auf die Privatnutzung, die zu buchen ist (#530), ein Pkw seine Entnahme.
 */
export function sichtbareAnlagen<A extends ListenAnlage>(anlagen: A[]): A[] {
  return anlagen.filter((a) => a.year !== null || (a.closing !== null && a.closing > 0) || (a.privateUseYear?.months.length ?? 0) > 0);
}

/** Privatnutzung des Jahres hinter der Art; beim Fahrrad gibt es keine Entnahme, nur Umsatzsteuer (#530) */
export function privatnutzungText(anlage: ListenAnlage): string {
  const jahr = anlage.privateUseYear;
  if (!jahr || jahr.months.length === 0) return "";
  return anlage.privateUse?.vehicle === "fahrrad"
    ? ` · Privatnutzung, Umsatzsteuer ${formatEuro(jahr.vat)}`
    : ` · Privatnutzung ${formatEuro(jahr.withdrawal)}`;
}
