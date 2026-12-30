import { formatTaxRate, type BasisPoints, type Cents, type ExpenseCategory } from "@haben/core";
import { bruttoNull } from "./steuersatz-lesen.ts";

/*
 * Versicherungsteuer in der KI-Auslesung (#4478). Versicherungsbeiträge sind von der Umsatzsteuer befreit (§ 4 Nr. 10
 * Buchst. a UStG). Die Versicherungsteuer darauf sieht auf dem Beleg aus wie Umsatzsteuer, ist aber keine Vorsteuer (§ 15
 * Abs. 1 Satz 1 Nr. 1 UStG) und gehört zum Aufwand. Meist sind es 19 %, bei Feuerversicherungen 22 % (§ 6 VersStG); weil bei Feuer,
 * Wohngebäude und Hausrat nur ein Teil des Beitrags zählt (§ 5 Abs. 1 Satz 1 Nr. 3 VersStG), auch 13,2 % oder 16,34 %.
 */

/** Teil von EXTRACTION_INSTRUCTIONS: was als Steuer zählt */
export const VERSICHERUNGSTEUER_ANWEISUNG =
  "Als Steuer zählt nur Umsatzsteuer (USt, Mehrwertsteuer, MwSt, VAT, auch unter ihrem ausländischen Namen). Andere Steuern und Abgaben wie Versicherungsteuer oder Bettensteuer sind keine: Ihr Satz ist nie steuersatz und ihr Betrag nie steuer. Sie zählen zum Nettobetrag, zu dem Umsatzsteuersatz, den der Beleg für sie ausweist, ohne einen zu 0 %. Weist eine Versicherung Versicherungsteuer aus (auch „Versicherungssteuer“ oder „VersSt“, meist 19 %, aber auch andere Sätze wie 22 %, 16,34 % oder 13,2 %), ist in betraege steuersatz 0, steuer 0.00 und netto der Beitrag einschließlich Versicherungsteuer, auch wenn der Beleg den Beitrag ohne sie „netto“ nennt. In positionen steht je Versicherung ebenso ihr Beitrag einschließlich Versicherungsteuer zu 0 %; nennt der Beleg die Versicherungsteuer nur in einer Summe für mehrere Versicherungen, ist sie dort eine eigene Zeile zu 0 %.";

/** Teil von EXTRACTION_INSTRUCTIONS: Ohne Steuer und Rechnungsnummer sähe sie sonst aus wie ein Abschlagsplan ohne Steuer */
export const BEITRAGSRECHNUNG_ANWEISUNG =
  "Die Beitragsrechnung einer Versicherung ist ein Beleg, auch ohne Rechnungsnummer, ohne Umsatzsteuer und für einen künftigen Zeitraum: Setze keinBeleg, kuenftigeForderung und abschlagszahlung auf false. Die Versicherungsscheinnummer gehört in vertragsnummer, nicht in rechnungsnummer.";

/** Aus `betraegeLesen`: die Beträge am Beleg und was dort fehlt, weil Satz oder Betrag nicht lesbar ist */
interface Gelesen {
  amounts: readonly { taxRate: BasisPoints; tax: Cents }[];
  ohneSatz: readonly { tax: Cents | null }[];
  ohneBetrag: readonly { taxRate: BasisPoints; tax: Cents | null }[];
}

/** Was am Beleg zu tun ist, damit der Beitrag mit der Versicherungsteuer zu 0 % steht; null, wenn die KI keine Umsatzsteuer liest */
function schrittZuNullProzent({ amounts, ohneSatz, ohneBetrag }: Gelesen, positionen: readonly { taxRate: BasisPoints }[]): string | null {
  const saetze = [...new Set([...amounts, ...positionen].flatMap(({ taxRate }) => (taxRate > 0 ? [formatTaxRate(taxRate)] : [])))];
  if (saetze.length > 0) return bruttoNull(saetze);
  // Die Steuer zu 0 % bliebe stehen, wenn sich nur der Betrag ändert
  if (amounts.some(({ tax }) => tax !== 0)) return "Leere in den Summen die Umsatzsteuer zu 0 % und tipp den Bruttobetrag der Position neu ein";
  // Hier rät ein anderer Hinweis, Satz oder Betrag am Beleg abzulesen, und dort steht der Satz der Versicherungsteuer
  if (ohneSatz.some(({ tax }) => tax !== 0) || ohneBetrag.some(({ taxRate, tax }) => taxRate > 0 || tax !== 0)) {
    return "Trag die Position mit dem Bruttobetrag zu 0 % ein";
  }
  return null;
}

/**
 * Hinweis, wenn die KI bei einer Versicherung trotzdem Umsatzsteuer liest; null ohne eine. Keine Sperre: Ein Beleg kann
 * daneben eine steuerpflichtige Leistung enthalten.
 */
export function versicherungsteuerHinweis(kategorie: ExpenseCategory, gelesen: Gelesen, positionen: readonly { taxRate: BasisPoints }[] | null): string | null {
  const schritt = kategorie === "versicherung" ? schrittZuNullProzent(gelesen, positionen ?? []) : null;
  return schritt && `Weist der Beleg Versicherungsteuer aus, ist sie keine Vorsteuer: ${schritt}`;
}
