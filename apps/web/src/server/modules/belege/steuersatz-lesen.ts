import { formatTaxRate, isCustomRate, parsePercent, parseTaxRate, type BasisPoints } from "@haben/core";

/*
 * Ausgelesene Steuersätze (#2805): vom Dezimaltext der KI in Basispunkte, dazu die Hinweise am Beleg, die für die KI-Auslesung
 * und die E-Rechnung gleich lauten. Ob ein Satz gebucht werden darf, entscheidet customRateProblem, nicht die Auslesung.
 */

/** Ein gedruckter Satz braucht nur wenige Zeichen; längeren Text aus der Antwort der KI liest Haben gar nicht erst */
const MAX_ZEICHEN = 20;

/** „4,9“, „4.90“ oder „4,9 %“ → 490; null, wenn der Satz fehlt, nicht lesbar ist oder über 25 % liegt. Nie ein Ersatz wie 0 % */
export function satzAusText(text: string): BasisPoints | null {
  if (text.length > MAX_ZEICHEN) return null;
  const gelesen = parseTaxRate(text);
  return "rate" in gelesen ? gelesen.rate : null;
}

/** Hinweis zu einem Satz über 25 % */
export const satzNichtUnterstuetzt = (rate: BasisPoints): string => `Steuersatz ${formatTaxRate(rate)} wird nicht unterstützt`;

/** Hinweis zu einem Satz, der fehlt oder kein Prozentsatz ist */
export const SATZ_NICHT_LESBAR = "Steuersatz nicht lesbar";

/** Warum `satzAusText` keinen Satz ergibt */
export function satzProblem(text: string): string {
  const rate = text.length > MAX_ZEICHEN ? null : parsePercent(text);
  return rate === null ? SATZ_NICHT_LESBAR : satzNichtUnterstuetzt(rate);
}

/** Satz im Hinweistext, mit gewöhnlichem Leerzeichen wie in den übrigen Hinweisen der Auslesung: 490 → „4,9 %“ */
export const satzText = (rate: BasisPoints): string => formatTaxRate(rate).replace("\u00a0", " ");

/**
 * Bitte um die Bestätigung nach § 24 UStG, wenn der Beleg einen eigenen Satz ausweist (#696); null ohne einen. Eigen ist,
 * was am Tag der Leistung (`date`) keine Vorgabe war (§ 27 Abs. 1 UStG).
 */
export function eigenerSatzHinweis(rates: readonly BasisPoints[], date: string): string | null {
  const eigene = [...new Set(rates.filter((rate) => isCustomRate(rate, date)))];
  if (eigene.length === 0) return null;
  return `${eigene.map(formatTaxRate).join(" und ")}: Vorsteuer nur als Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG). Prüf und bestätige ihn. Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer. Wähle dort 0 %`;
}
