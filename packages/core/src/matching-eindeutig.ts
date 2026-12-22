import { GRUND_BETRAG_EXAKT, GRUND_RECHNUNGSNUMMER, GRUND_VERWENDUNGSZWECK, grundBestellnummer, istGrundReferenz, nenntPosten } from "./matching-gruende.ts";
import { compact, type MatchTransaction, purposeContainsNumber, type Suggestion } from "./matching.ts";

/**
 * Bestellnummern, die an mehr als einer der Rechnungen stehen, in der Schreibweise jeder Rechnung; verglichen wie im
 * Vorschlag ohne Groß- und Kleinschreibung und Trennzeichen. `jeRechnung` nennt je Rechnung ihre Bestellnummern.
 */
export function mehrfacheBestellnummern(jeRechnung: readonly (readonly string[])[]): Set<string> {
  const anzahl = new Map<string, number>();
  for (const nummern of jeRechnung) {
    for (const nummer of new Set(nummern.map(compact))) anzahl.set(nummer, (anzahl.get(nummer) ?? 0) + 1);
  }
  return new Set(jeRechnung.flat().filter((nummer) => (anzahl.get(compact(nummer)) ?? 0) > 1));
}

/**
 * Ob der Vorschlag die Rechnung über eine Bestellnummer nennt, die nur an ihr steht. Steht sie noch an einer anderen
 * Rechnung, kann eine doppelte Zahlung der anderen gemeint sein, auch wenn die schon bezahlt ist.
 */
const nenntBestellung = ({ item, reasons }: Suggestion): boolean =>
  item.orderReferences?.some((nummer) => reasons.includes(grundBestellnummer(nummer)) && !item.sharedOrderReferences?.includes(nummer)) ?? false;

/**
 * Ob der Vorschlag die Rechnung so sicher nennt, dass die Bankliste ohne Klick buchen darf. Der Verwendungszweck der
 * Rechnung zählt schon im Vorschlag nur ohne angrenzende Buchstaben und Ziffern, die Referenz aus Haben nur ganz. Die
 * Rechnungsnummer zählt im Vorschlag schon, wenn nur ihr Ziffernteil für sich steht („Ware 1001“ für RE-1001); ohne
 * Klick muss sie ganz und für sich stehen, Groß- und Kleinschreibung und Trennzeichen wie im Vorschlag.
 */
function nenntSicher(tx: Pick<MatchTransaction, "purpose">, { item, reasons }: Suggestion): boolean {
  if (reasons.some((grund) => grund === GRUND_VERWENDUNGSZWECK || istGrundReferenz(grund))) return true;
  return reasons.includes(GRUND_RECHNUNGSNUMMER) && purposeContainsNumber(tx.purpose, item.number, "alphanumeric");
}

/**
 * Der Vorschlag, den die Bankliste ohne Klick buchen darf, sonst null. `vorschlaege` sind alle Vorschläge von
 * `suggestMatches` für den Umsatz, nicht nur der beste. Eindeutig ist ein Zahlungseingang nur, wenn
 * - er genau den offenen Betrag einer Ausgangsrechnung in Euro trifft, ohne Skonto, Kursdifferenz oder offene Korrektur,
 *   und selbst in der Währung der Rechnung steht (`currency` des Umsatzes; ein Betrag in anderer Währung ist ein anderer),
 * - der Umsatz die Rechnung nennt: ihre vollständige Nummer oder ihren eindeutigen Verwendungszweck (BT-83), jeweils
 *   ohne angrenzende Buchstaben oder Ziffern, oder er trägt die Referenz einer Lastschrift aus Haben; mit `bestellnummer`
 *   reicht auch ihre ganze Bestellnummer, wenn sie an keiner anderen Rechnung steht (ein Zahlungsdienstleister nennt die
 *   Bestellung statt der Rechnung, #3714),
 * - und kein anderer offener Posten denselben Betrag hat oder ebenfalls genannt ist.
 * IBAN und Name allein reichen nie: Sie sagen, wer zahlt, nicht welche Rechnung.
 */
export function eindeutigeRechnungszahlung(
  tx: Pick<MatchTransaction, "amount" | "purpose"> & { currency: string },
  vorschlaege: readonly Suggestion[],
  { bestellnummer = false }: { bestellnummer?: boolean } = {},
): Suggestion | null {
  if (tx.amount <= 0) return null;
  const treffer = vorschlaege.filter((v) => v.reasons.includes(GRUND_BETRAG_EXAKT) || v.reasons.some(nenntPosten));
  const [einziger] = treffer;
  if (!einziger || treffer.length !== 1) return null;
  const { item } = einziger;
  const waehrung = item.currency ?? "EUR";
  if (item.type !== "invoice" || waehrung !== "EUR" || tx.currency !== waehrung) return null;
  if (item.open !== tx.amount || einziger.amount !== tx.amount) return null;
  if (einziger.skonto || einziger.exchangeDifference || einziger.corrections || item.openCorrections?.length) return null;
  const genannt = nenntSicher(tx, einziger) || (bestellnummer && nenntBestellung(einziger));
  return einziger.reasons.includes(GRUND_BETRAG_EXAKT) && genannt ? einziger : null;
}
