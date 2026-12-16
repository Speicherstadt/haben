/** Standardintervalle in Haben, auch für Dauerbelege und die Normalisierung von Importen. */
export const RECURRENCES = {
  P1W: "wöchentlich",
  P2W: "alle 2 Wochen",
  P4W: "alle 4 Wochen",
  P1M: "monatlich",
  P2M: "alle 2 Monate",
  P3M: "vierteljährlich",
  P6M: "halbjährlich",
  P1Y: "jährlich",
} as const;

export type Recurrence = keyof typeof RECURRENCES;

export const RECURRENCE_KEYS = Object.keys(RECURRENCES) as [Recurrence, ...Recurrence[]];

export function isRecurrence(value: string): value is Recurrence {
  return Object.hasOwn(RECURRENCES, value);
}

/**
 * Rechnungsvorlagen erlauben zusätzlich freie Monats- und Jahresintervalle. Zwischen 0001-01 und
 * 9999-12 liegen höchstens 119987 Monate bzw. 9998 ganze Jahre. Das konkrete Startdatum begrenzt sie weiter.
 * Derselbe Ausdruck gilt in Postgres und OpenAPI.
 */
export const INVOICE_RECURRENCE_PATTERN = /^P(?!(?:11998[89]|11999[0-9])M|9999Y)(?:[124]W|(?:[1-9][0-9]{0,4}|1[01][0-9]{4})M|[1-9][0-9]{0,3}Y)$/;

export function isInvoiceRecurrence(value: string): boolean {
  return INVOICE_RECURRENCE_PATTERN.test(value);
}

/** Wochen oder Monate eines gültigen Intervalls; ein Jahr sind 12 Monate */
export function recurrenceParts(recurrence: string): { weeks: number; months: null } | { weeks: null; months: number } {
  const count = Number(recurrence.slice(1, -1));
  const unit = recurrence.at(-1);
  if (unit === "W") return { weeks: count, months: null };
  return { weeks: null, months: unit === "Y" ? count * 12 : count };
}

/** „wöchentlich“, „alle 2 Monate“ …; unbekannt: Strich */
export function recurrenceLabel(value: string): string {
  if (isRecurrence(value)) return RECURRENCES[value];
  if (!isInvoiceRecurrence(value)) return "–";
  return `alle ${value.slice(1, -1)} ${value.endsWith("Y") ? "Jahre" : "Monate"}`;
}

/**
 * Dauer nach ISO 8601 aus Fremddaten („P0Y0M1W“, „P1Y0M“, „P14D“) als Intervall von Haben; null, wenn Haben es nicht
 * kennt oder Monate und Wochen gemischt sind. Tage zählen nur in ganzen Wochen.
 */
export function parseRecurrence(value: string | null | undefined): Recurrence | null {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec((value ?? "").trim());
  if (!m || m[0] === "P") return null;
  const months = Number(m[1] ?? 0) * 12 + Number(m[2] ?? 0);
  const days = Number(m[3] ?? 0) * 7 + Number(m[4] ?? 0);
  if (months > 0 && days > 0) return null;
  const candidate = months > 0 ? (months % 12 === 0 ? `P${months / 12}Y` : `P${months}M`) : days > 0 && days % 7 === 0 ? `P${days / 7}W` : "";
  return isRecurrence(candidate) ? candidate : null;
}
