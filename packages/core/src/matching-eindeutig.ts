import { GRUND_BETRAG_EXAKT, GRUND_RECHNUNGSNUMMER, GRUND_VERWENDUNGSZWECK, istGrundReferenz, nenntPosten } from "./matching-gruende.ts";
import type { MatchTransaction, Suggestion } from "./matching.ts";

/** Merkmale, die für die Zuordnung ohne Klick so sicher sind wie die Rechnungsnummer */
const sicheresMerkmal = (grund: string) => grund === GRUND_RECHNUNGSNUMMER || grund === GRUND_VERWENDUNGSZWECK || istGrundReferenz(grund);

/**
 * Der Vorschlag, den die Bankliste ohne Klick buchen darf, sonst null. `vorschlaege` sind alle Vorschläge von
 * `suggestMatches` für den Umsatz, nicht nur der beste. Eindeutig ist ein Zahlungseingang nur, wenn
 * - er genau den offenen Betrag einer Ausgangsrechnung in Euro trifft, ohne Skonto, Kursdifferenz oder offene Korrektur,
 * - der Umsatz die Rechnung nennt: ihre Nummer oder ihren eindeutigen Verwendungszweck (BT-83), oder er trägt die
 *   Referenz einer Lastschrift aus Haben,
 * - und kein anderer offener Posten denselben Betrag hat oder ebenfalls genannt ist.
 * IBAN und Name allein reichen nie: Sie sagen, wer zahlt, nicht welche Rechnung.
 */
export function eindeutigeRechnungszahlung(tx: Pick<MatchTransaction, "amount">, vorschlaege: readonly Suggestion[]): Suggestion | null {
  if (tx.amount <= 0) return null;
  const treffer = vorschlaege.filter((v) => v.reasons.includes(GRUND_BETRAG_EXAKT) || v.reasons.some(nenntPosten));
  const [einziger] = treffer;
  if (!einziger || treffer.length !== 1) return null;
  const { item, reasons } = einziger;
  if (item.type !== "invoice" || (item.currency !== undefined && item.currency !== "EUR")) return null;
  if (item.open !== tx.amount || einziger.amount !== tx.amount) return null;
  if (einziger.skonto || einziger.exchangeDifference || einziger.corrections || item.openCorrections?.length) return null;
  return reasons.includes(GRUND_BETRAG_EXAKT) && reasons.some(sicheresMerkmal) ? einziger : null;
}
