import { formatTaxRate, type BasisPoints, type Cents, type ExpenseCategory } from "@haben/core";
import { bruttoNull } from "./steuersatz-lesen.ts";

/*
 * Versicherungsteuer in der KI-Auslesung (#4478). Versicherungsbeiträge sind von der Umsatzsteuer befreit (§ 4 Nr. 10
 * Buchst. a UStG). Die Versicherungsteuer darauf, meist 19 %, bei Feuerversicherungen 22 % (§ 6 VersStG), sieht auf dem Beleg
 * aus wie Umsatzsteuer, ist aber keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 UStG) und gehört zum Aufwand.
 */

/** Teil von EXTRACTION_INSTRUCTIONS: was als Steuer zählt */
export const VERSICHERUNGSTEUER_ANWEISUNG =
  "Als Steuer zählt nur Umsatzsteuer (USt, Mehrwertsteuer, MwSt, VAT, auch unter ihrem ausländischen Namen). Andere Steuern und Abgaben wie Versicherungsteuer oder Bettensteuer sind keine: Ihr Satz ist nie steuersatz und ihr Betrag nie steuer. Sie zählen zum Nettobetrag, zu dem Umsatzsteuersatz, den der Beleg für sie ausweist, ohne einen zu 0 %. Weist eine Versicherung Versicherungsteuer aus (auch „Versicherungssteuer“ oder „VersSt“, meist 19 %, bei Feuerversicherungen 22 %), ist in betraege steuersatz 0, steuer 0.00 und netto der Beitrag einschließlich Versicherungsteuer, auch wenn der Beleg den Beitrag ohne sie „netto“ nennt. In positionen steht je Versicherung ebenso ihr Beitrag einschließlich Versicherungsteuer zu 0 %; nennt der Beleg die Versicherungsteuer nur in einer Summe für mehrere Versicherungen, ist sie dort eine eigene Zeile zu 0 %.";

/** Teil von EXTRACTION_INSTRUCTIONS: Ohne Steuer und Rechnungsnummer sähe sie sonst aus wie ein Abschlagsplan ohne Steuer */
export const BEITRAGSRECHNUNG_ANWEISUNG =
  "Die Beitragsrechnung einer Versicherung ist ein Beleg, auch ohne Rechnungsnummer, ohne Umsatzsteuer und für einen künftigen Zeitraum: Setze keinBeleg, kuenftigeForderung und abschlagszahlung auf false. Die Versicherungsscheinnummer gehört in vertragsnummer, nicht in rechnungsnummer.";

/**
 * Hinweis, wenn die KI bei einer Versicherung trotzdem Umsatzsteuer liest; null ohne eine. Keine Sperre: Ein Beleg kann
 * daneben eine steuerpflichtige Leistung enthalten. Auch eine Steuer ohne Satz über 0 % zählt (null: nicht lesbar): Der Hinweis
 * zum fehlenden Satz rät, ihn am Beleg abzulesen, und dort steht der Satz der Versicherungsteuer.
 */
export function versicherungsteuerHinweis(kategorie: ExpenseCategory, zeilen: readonly { taxRate?: BasisPoints; tax?: Cents | null }[]): string | null {
  if (kategorie !== "versicherung") return null;
  const saetze = [...new Set(zeilen.flatMap(({ taxRate = 0 }) => (taxRate > 0 ? [formatTaxRate(taxRate)] : [])))];
  if (saetze.length === 0 && zeilen.every(({ tax = 0 }) => tax === 0)) return null;
  const schritt = saetze.length > 0 ? bruttoNull(saetze) : "Trag die Position mit dem Bruttobetrag zu 0 % ein";
  return `Weist der Beleg Versicherungsteuer aus, ist sie keine Vorsteuer: ${schritt}`;
}
