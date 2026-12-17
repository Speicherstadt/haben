import { zeitraumImDateinamen } from "./bwa-export.ts";
import type { Zeitraum } from "./bwa-zeitraum.ts";
import { formatRate } from "./invoice.ts";
import type { BasisPoints, Cents } from "./money.ts";

/*
 * Kassenbuch als Bericht (#3363): die Zeilen eines Zeitraums mit Anfangsbestand, Summen und Endbestand, für Seite, CSV und PDF.
 * Einnahme und Ausgabe meinen Kasseneinnahmen und Kassenausgaben (§ 146 Abs. 1 Satz 2 AO), also jede Bewegung von Bargeld,
 * auch Einlage, Entnahme und Geldtransit.
 */

/** Im Betrag enthaltene Umsatzsteuer zu einem Satz, Vorzeichen wie der Betrag in der Kasse */
export interface CashBookTax {
  rate: BasisPoints;
  tax: Cents;
}

export interface CashBookReportEntry {
  number: number;
  date: string;
  /** Art der Zeile (cashEntryLabel) */
  label: string;
  text: string;
  /** Nummer der Rechnung oder des Belegs, leer ohne */
  reference: string;
  /** Eingang positiv, Ausgang negativ */
  amount: Cents;
  /** Bestand nach dieser Zeile */
  balance: Cents;
  taxes: readonly CashBookTax[];
  /** Grund, warum keine Umsatzsteuer enthalten ist, etwa „Kleinunternehmer (§ 19 UStG)“ */
  taxNote: string;
  /** Durch eine Gegenzeile aufgehoben */
  reversed: boolean;
  /** Gesellschafter einer Einlage oder Entnahme bei der GbR, leer ohne */
  partner: string;
}

export interface CashBookReport {
  firma: string;
  zeitraum: Zeitraum;
  /** Tag, an dem der Bericht erstellt ist */
  stand: string;
  opening: Cents;
  closing: Cents;
  entries: readonly CashBookReportEntry[];
}

export interface CashBookTotals {
  income: Cents;
  expense: Cents;
}

/** „19 %“, ein eigener Satz mit Komma: „5,5 %“ */
export const cashBookRateText = (rate: BasisPoints): string => formatRate(rate).replace(".", ",");

/** Summe der Einnahmen und der Ausgaben, beide ohne Vorzeichen; ein Storno zählt auf der Seite seiner Gegenzeile */
export function cashBookTotals(entries: readonly { amount: Cents }[]): CashBookTotals {
  const sum = (sign: 1 | -1) => entries.reduce((total, { amount }) => total + Math.max(sign * amount, 0), 0);
  return { income: sum(1), expense: sum(-1) };
}

/** Summen je Art in der Reihenfolge, in der sie zuerst vorkommt */
export function cashBookTotalsByLabel(entries: readonly { label: string; amount: Cents }[]): (CashBookTotals & { label: string })[] {
  return [...new Set(entries.map((e) => e.label))].map((label) => ({ label, ...cashBookTotals(entries.filter((e) => e.label === label)) }));
}

/** „Kassenbuch-2026-03-Muster-GmbH.pdf“, nach demselben Schema wie die BWA (bwaDateiname) */
export function cashBookFilename(zeitraum: Zeitraum, extension: "csv" | "pdf", firma: string): string {
  return `Kassenbuch-${zeitraumImDateinamen(zeitraum)}${firma ? `-${firma}` : ""}.${extension}`;
}
