import { GRUND_BETRAG_EXAKT, GRUND_RECHNUNGSNUMMER, GRUND_VERWENDUNGSZWECK, istGrundReferenz, nenntPosten } from "./matching-gruende.ts";
import { compact, istLangeBestellnummer, purposeContainsNumber } from "./matching-text.ts";
import { type MatchTransaction, type OpenItem, type Suggestion, transactionHasReference } from "./matching.ts";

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
 * Eine Nummer, die der Text als Bestellung einführt: „Bestellung 1001“, „Order #1001“, „Auftrag Nr. 1001“ oder nur
 * „#1001“, aber nicht „Rechnung #1001“
 */
const BESTELLANGABE =
  /\b(?:bestell[a-zäöüß]*|order|auftrag[a-zäöüß]*)[^a-z0-9·]{0,3}(?:(?:nr|nummer|number|no|id)[^a-z0-9·]{1,3})?[a-z0-9][^\s·,;]*|(?<!(?:rechnung|invoice)[^a-z0-9·]{0,3})#[^\s·,;]+/g;

/**
 * Ob der Vorschlag die Rechnung so sicher nennt, dass die Bankliste ohne Klick buchen darf. Der Verwendungszweck der
 * Rechnung zählt schon im Vorschlag nur ohne angrenzende Buchstaben und Ziffern, die Referenz aus Haben nur ganz. Die
 * Rechnungsnummer zählt im Vorschlag schon, wenn nur ihr Ziffernteil für sich steht („Ware 1001“ für RE-1001); ohne
 * Klick muss sie ganz und für sich stehen, Groß- und Kleinschreibung und Trennzeichen wie im Vorschlag. Mit
 * `bestellnummerReicht` nennt der Umsatz Bestellungen: Die Bestellung 1001 ist dann nicht die Rechnung 1001.
 */
function nenntSicher(tx: Pick<MatchTransaction, "purpose">, { item, reasons }: Suggestion, bestellnummerReicht: boolean): boolean {
  if (reasons.some((grund) => grund === GRUND_VERWENDUNGSZWECK || istGrundReferenz(grund))) return true;
  if (bestellnummerReicht && nenntBestellung(tx, item)) return true;
  const purpose = bestellnummerReicht ? tx.purpose.toLowerCase().replace(BESTELLANGABE, " · ") : tx.purpose;
  return reasons.includes(GRUND_RECHNUNGSNUMMER) && purposeContainsNumber(purpose, item.number, "alphanumeric");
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

/** Zahlt derselbe: gleiche IBAN oder gleicher Name, ohne Groß- und Kleinschreibung */
const gleicheGegenpartei = (a: MatchTransaction, b: MatchTransaction): boolean =>
  [
    [a.counterpartyIban, b.counterpartyIban],
    [a.counterpartyName, b.counterpartyName],
  ].some(([x, y]) => !!x && !!y && compact(x) !== "" && compact(x) === compact(y));

/**
 * Ob der Abgang den Zahlungseingang zur Rechnung `item` wieder zurückholt (Rücklastschrift, Rückbuchung, volle
 * Erstattung): derselbe Betrag am selben Tag oder später, und er nennt die Rechnung oder geht an den Zahler. Beide
 * stehen auf demselben Konto. Die Rechnung ist dann trotz des Eingangs nicht bezahlt, das entscheidet eine Person.
 */
export function holtZahlungZurueck(abgang: MatchTransaction, eingang: MatchTransaction, item: OpenItem): boolean {
  if (abgang.amount !== -eingang.amount || abgang.bookingDate < eingang.bookingDate) return false;
  const nummern = [item.number, item.paymentReference ?? "", ...(item.orderReferences ?? [])];
  return (
    nummern.some((nummer) => purposeContainsNumber(abgang.purpose, nummer, "alphanumeric")) ||
    (item.references?.some((referenz) => transactionHasReference(abgang, referenz)) ?? false) ||
    gleicheGegenpartei(abgang, eingang)
  );
}
