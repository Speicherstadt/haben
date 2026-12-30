import { type PriceMode, TAX_TREATMENTS, type TaxTreatment } from "@haben/core";

/*
 * Wörter für Preise und Summen eines Belegs in Editor und Ansicht (#4498), wie auf dem Blatt: Weist er keine Umsatzsteuer
 * aus (Kleinunternehmer, Reverse Charge, Ausfuhr usw.), sind netto und brutto gleich, und beide Wörter klängen nach einer
 * Steuer. Es zählt `showsVat`, nicht ein Steuerbetrag von 0,00 €: Der Nullsteuersatz (§ 12 Abs. 3 UStG) ist ausgewiesen.
 */

/** Wofür die Preise eines Belegs gelten; null, wenn er keine Umsatzsteuer ausweist */
export type PreisBasis = PriceMode | null;

export const weistSteuerAus = (behandlung: TaxTreatment): boolean => TAX_TREATMENTS[behandlung].showsVat;

export const preisBasis = (behandlung: TaxTreatment, priceMode: PriceMode): PreisBasis => (weistSteuerAus(behandlung) ? priceMode : null);

/** „Einzelpreis netto“, „300,00 € brutto“; ohne Umsatzsteuer nur „Einzelpreis“, „300,00 €“ */
export const mitBasis = (text: string, basis: PreisBasis): string => (basis ? `${text} ${basis}` : text);

/** Name des Betrags einer Position, wie die letzte Spalte auf dem Blatt */
export const positionsbetragName = (basis: PreisBasis): string => (basis ? `Gesamt ${basis}` : "Betrag");

/** Name der einen Summe eines Belegs, wo Netto und Umsatzsteuer nicht danebenstehen */
export const summenName = (steuerAusgewiesen: boolean): string => (steuerAusgewiesen ? "Brutto" : "Gesamtbetrag");

export type Summenzeile = { label: string; value: string; strong?: boolean };

/**
 * Summen eines Belegs in einer Ansicht oder Rückfrage: Netto, Umsatzsteuer und Brutto, ohne Steuerausweis nur der
 * Gesamtbetrag. Eine Kaution (#1664) steht vor der letzten Zeile, ohne Steuerausweis mit der Summe ohne sie davor.
 */
export function summenzeilen(summen: {
  geld: (cents: number) => string;
  steuerAusgewiesen: boolean;
  net: number;
  /** Ein Betrag oder je Satz eine Zeile mit eigenem Namen */
  steuern: readonly { label: string; tax: number }[];
  gross: number;
  kaution?: number;
}): Summenzeile[] {
  const { geld, steuerAusgewiesen, net, steuern, gross, kaution = 0 } = summen;
  const davor = steuerAusgewiesen
    ? [{ label: "Netto", value: geld(net) }, ...steuern.map(({ label, tax }) => ({ label, value: geld(tax) }))]
    : kaution !== 0
      ? [{ label: "Summe ohne Kaution", value: geld(net) }]
      : [];
  return [
    ...davor,
    ...(kaution !== 0 ? [{ label: "Kaution (ohne Umsatzsteuer)", value: geld(kaution) }] : []),
    { label: summenName(steuerAusgewiesen), value: geld(gross), strong: true },
  ];
}
