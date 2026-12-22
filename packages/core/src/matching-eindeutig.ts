import { GRUND_BETRAG_EXAKT, GRUND_RECHNUNGSNUMMER, GRUND_VERWENDUNGSZWECK, istGrundReferenz, nenntPosten } from "./matching-gruende.ts";
import { compact, istLangeBestellnummer, nenntAlsRechnung, nenntAndereRechnung, nenntRechnungsnummer, purposeContainsNumber } from "./matching-text.ts";
import { type MatchTransaction, type OpenItem, type Suggestion, suggestMatches } from "./matching.ts";

/**
 * Nummern, die an mehr als einer der Rechnungen stehen, in der Schreibweise jeder Rechnung; verglichen wie im Vorschlag
 * ohne Groß- und Kleinschreibung und Trennzeichen. `jeRechnung` nennt je Rechnung ihre Bestellnummern und ihre eigene.
 */
export function mehrfacheNummern(jeRechnung: readonly (readonly string[])[]): Set<string> {
  const anzahl = new Map<string, number>();
  for (const nummern of jeRechnung) {
    for (const nummer of new Set(nummern.map(compact))) anzahl.set(nummer, (anzahl.get(nummer) ?? 0) + 1);
  }
  return new Set(jeRechnung.flat().filter((nummer) => (anzahl.get(compact(nummer)) ?? 0) > 1));
}

/**
 * Ob der Umsatz die Rechnung über eine ganze Bestellnummer nennt, die nur an ihr steht. Steht sie noch an einer anderen
 * Rechnung, kann eine doppelte Zahlung der anderen gemeint sein, auch wenn die schon bezahlt ist. Ohne Ziffer ist es
 * keine Nummer: Im Feld steht auch „telefonisch“, und das nennt keine Bestellung.
 */
const nenntBestellung = ({ purpose }: Pick<MatchTransaction, "purpose">, { orderReferences, sharedOrderReferences }: OpenItem): boolean =>
  orderReferences?.some(
    (nummer) =>
      istLangeBestellnummer(nummer) && /\d/.test(nummer) && !sharedOrderReferences?.includes(nummer) && purposeContainsNumber(purpose, nummer, "whole"),
  ) ?? false;

/**
 * Ob der Umsatz die Rechnung über ihren eigenen Verwendungszweck (BT-83) nennt, etwa „WC-2026-001“ für 2026-001, obwohl
 * der Vorschlag nur die Rechnungsnummer als Grund nennt (`nummerHinweis`). Die Nummer muss auch hier für sich stehen, und
 * vor dem Verwendungszweck darf kein fremdes Kürzel hängen. Beginnt er mit der Nummer, erklärt er nicht, was vor ihr steht.
 */
const nenntEigenenZweck = ({ purpose }: Pick<MatchTransaction, "purpose">, { item, nenntVerwendungszweck }: Suggestion): boolean =>
  nenntVerwendungszweck === true &&
  !compact(item.paymentReference ?? "").startsWith(compact(item.number)) &&
  purposeContainsNumber(purpose, item.number, "alphanumeric") &&
  nenntRechnungsnummer(purpose, item.paymentReference ?? "");

/**
 * Ob der Vorschlag die Rechnung so sicher nennt, dass die Bankliste ohne Klick buchen darf. Der Verwendungszweck der
 * Rechnung zählt schon im Vorschlag nur ohne angrenzende Buchstaben und Ziffern, die Referenz aus Haben nur ganz. Die
 * Rechnungsnummer zählt im Vorschlag schon, wenn nur ihr Ziffernteil für sich steht („Ware 1001“ für RE-1001); ohne
 * Klick muss sie ganz und für sich stehen, Groß- und Kleinschreibung und Trennzeichen wie im Vorschlag, und darf zu
 * nichts anderem gehören („Angebot AN-2026-001“). Mit `bestellnummerReicht` nennt der Umsatz Bestellungen: Eine Nummer
 * nur aus Ziffern muss dann als Rechnung dastehen, die Bestellung 1001 ist nicht die Rechnung 1001.
 */
function nenntSicher(tx: Pick<MatchTransaction, "purpose">, vorschlag: Suggestion, bestellnummerReicht: boolean): boolean {
  const { item, reasons } = vorschlag;
  if (reasons.some((grund) => grund === GRUND_VERWENDUNGSZWECK || istGrundReferenz(grund))) return true;
  if (bestellnummerReicht && nenntBestellung(tx, item)) return true;
  if (!reasons.includes(GRUND_RECHNUNGSNUMMER)) return false;
  if (!nenntRechnungsnummer(tx.purpose, item.number) && !nenntEigenenZweck(tx, vorschlag)) return false;
  return !bestellnummerReicht || /[a-z]/i.test(item.number) || nenntAlsRechnung(tx.purpose, item.number);
}

/**
 * Der Vorschlag, den die Bankliste ohne Klick buchen darf, sonst null. `vorschlaege` sind alle Vorschläge von
 * `suggestMatches` für den Umsatz, nicht nur der beste. Eindeutig ist ein Zahlungseingang nur, wenn
 * - er genau den offenen Betrag einer Ausgangsrechnung in Euro trifft, ohne Skonto, Kursdifferenz oder offene Korrektur,
 *   und selbst in der Währung der Rechnung steht (`currency` des Umsatzes; ein Betrag in anderer Währung ist ein anderer),
 * - der Umsatz die Rechnung nennt: ihre vollständige Nummer oder ihren eindeutigen Verwendungszweck (BT-83), jeweils
 *   ohne angrenzende Buchstaben oder Ziffern, oder er trägt die Referenz einer Lastschrift aus Haben; mit
 *   `bestellnummerReicht` reicht auch ihre ganze Bestellnummer, wenn sie an keiner anderen Rechnung steht (ein
 *   Zahlungsdienstleister nennt die Bestellung statt der Rechnung, #3714),
 * - und kein anderer offener Posten denselben Betrag hat oder ebenfalls genannt ist.
 * IBAN und Name allein reichen nie: Sie sagen, wer zahlt, nicht welche Rechnung.
 */
export function eindeutigeRechnungszahlung(
  tx: Pick<MatchTransaction, "amount" | "purpose"> & { currency: string },
  vorschlaege: readonly Suggestion[],
  { bestellnummerReicht = false }: { bestellnummerReicht?: boolean } = {},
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
  return einziger.reasons.includes(GRUND_BETRAG_EXAKT) && nenntSicher(tx, einziger, bestellnummerReicht) ? einziger : null;
}

/**
 * Ob der Umsatz die Rechnung nennt, so wie es für einen Vorschlag reicht: auch ungenau oder nur über ihre Bestellnummer.
 * Die zählt nicht, wenn er ausdrücklich eine andere Rechnung nennt: Bei einer Rahmenbestellung steht sie an jeder.
 */
export function nenntRechnungImVorschlag(tx: MatchTransaction, item: OpenItem): boolean {
  const posten = nenntAndereRechnung(tx.purpose, item.number, item.orderReferences) ? { ...item, orderReferences: [] } : item;
  return suggestMatches(tx, [posten], 1).some((vorschlag) => vorschlag.reasons.some(nenntPosten));
}
