import { formatDecimal, formatEuro, formatTaxRate, isCustomRate, parsePercent, parseTaxRate, type BasisPoints, type Cents } from "@haben/core";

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

/** Betrag in der Währung des Belegs für die Hinweise: „12,00 €“, sonst „12,00 CHF“ */
export const belegbetrag = (currency: string) => (cents: Cents) => (currency === "EUR" ? formatEuro(cents) : `${formatDecimal(cents)} ${currency}`);

type Zeilenbetrag = { net: Cents; tax: Cents };
const nettoUndSteuer = ({ net, tax }: Zeilenbetrag, betrag: (cents: Cents) => string) => `: netto ${betrag(net)}, Steuer ${betrag(tax)}`;
const nichtUnterstuetzt = (rate: BasisPoints) => `Steuersatz ${formatTaxRate(rate)} wird nicht unterstützt`;
const NICHT_LESBAR = "Steuersatz nicht lesbar";
const KEINE_VORSTEUER = "Ausländische Umsatzsteuer, etwa aus Österreich, ist keine Vorsteuer";
/** Netto eingegeben ließe der Wechsel auf 0 % die Steuer als Rest stehen; brutto bleibt der ganze Betrag */
const BRUTTO_NULL = "Stell „Beträge“ auf „Brutto“ und wähle den Satz 0 %";

const prozentAus = (text: string) => (text.length > MAX_ZEICHEN ? null : parsePercent(text));

/** Warum `satzAusText` keinen Satz ergibt, kurz für eine Belegzeile */
export function satzProblem(text: string): string {
  const rate = prozentAus(text);
  return rate === null ? NICHT_LESBAR : nichtUnterstuetzt(rate);
}

/** Hinweis zu einem Betrag mit einem Satz über 25 %: Das Formular nimmt ihn auch nicht an */
export const satzZuHochHinweis = (rate: BasisPoints, zeile: Zeilenbetrag | null, betrag: (cents: Cents) => string): string =>
  `${nichtUnterstuetzt(rate)}${zeile ? nettoUndSteuer(zeile, betrag) : ""}. Ausländische Umsatzsteuer ist keine Vorsteuer: Ergänze die Position mit dem Bruttobetrag zu 0 %`;

/**
 * Hinweis zu einem Betrag, dessen Satz `satzAusText` nicht liest, mit dem nächsten Schritt; `zeile` ist null, wenn auch der
 * Betrag nicht lesbar ist. Ohne den Satz zu nennen, läge „Rest als Position“ nahe, und das nimmt den Satz der vorigen Position.
 */
export function satzFehltHinweis(text: string, zeile: Zeilenbetrag | null, betrag: (cents: Cents) => string): string {
  const rate = prozentAus(text);
  if (rate !== null) return satzZuHochHinweis(rate, zeile, betrag);
  if (!zeile) return `${NICHT_LESBAR}. Lies ihn am Beleg ab und ergänze die Position`;
  const schritt =
    zeile.tax === 0 ? "Ergänze die Position; weist der Beleg keine Steuer aus, mit 0 %" : "Lies ihn am Beleg ab und ergänze die Position mit diesem Satz";
  return `${NICHT_LESBAR}${nettoUndSteuer(zeile, betrag)}. ${schritt}`;
}

/** Satz im Hinweistext, mit gewöhnlichem Leerzeichen wie in den übrigen Hinweisen der Auslesung: 490 → „4,9 %“ */
export const satzText = (rate: BasisPoints): string => formatTaxRate(rate).replace("\u00a0", " ");

/**
 * Hinweis zu eigenen Sätzen (#696), also solchen, die am Tag der Leistung (`date`) keine Vorgabe waren (§ 27 Abs. 1 UStG);
 * null ohne einen. Er verspricht nur, was customRateProblem beim Buchen zulässt: die Bestätigung nach § 24 UStG für einen
 * Satz und nur in Euro.
 */
export function eigenerSatzHinweis(rates: readonly BasisPoints[], date: string, currency: string): string | null {
  const eigene = [...new Set(rates.filter((rate) => isCustomRate(rate, date)))];
  if (eigene.length === 0) return null;
  const saetze = eigene.map(formatTaxRate).join(" und ");
  if (currency !== "EUR") return `${saetze}: Ausländische Umsatzsteuer ist keine Vorsteuer. ${BRUTTO_NULL}`;
  const bestaetigen =
    eigene.length > 1
      ? "Haben bucht höchstens einen eigenen Satz je Beleg"
      : "Vorsteuer nur als Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG), dann setz den Haken unter den Positionen";
  return `${saetze}: ${bestaetigen}. ${KEINE_VORSTEUER}: ${BRUTTO_NULL}`;
}
