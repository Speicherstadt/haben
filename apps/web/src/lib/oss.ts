import {
  type Cents,
  euSchwelleUeberschritten,
  formatTaxRate,
  istOss,
  kalenderjahr,
  type OssFirma,
  ossSaetze,
  ossTeilnahmeProblem,
  type OutgoingTaxDetails,
  TAX_RATES,
  type TaxTreatment,
} from "@haben/core";

/* One-Stop-Shop im Rechnungseditor (#3657): wann er zur Wahl steht und welche Sätze eine Position dann hat. Regeln und Quellen: packages/core/src/oss-saetze.ts */

/** Einstellungen der Firma und der Stand zur Schwelle im laufenden Kalenderjahr und in den beiden daneben */
export interface OssKontext extends OssFirma {
  stand: { jahr: number; vorjahr: Cents; laufend: Cents }[];
}

/** Bietet der Editor den One-Stop-Shop für diese Rechnung an? Dieselbe Regel wie beim Festschreiben (ossProbleme) */
export function ossWaehlbar(oss: OssKontext | null | undefined, leistungstag: string, netto: Cents): boolean {
  if (!oss) return false;
  const stand = oss.stand.find((s) => s.jahr === kalenderjahr(leistungstag));
  return ossTeilnahmeProblem(oss, leistungstag, stand !== undefined && euSchwelleUeberschritten(stand, netto)) === null;
}

type MitSatz = { taxRate: number };
const satzGesetzt = <P extends MitSatz>(lines: readonly P[], erlaubt: readonly number[], satz: number): P[] =>
  lines.map((line) => (erlaubt.includes(line.taxRate) ? line : { ...line, taxRate: satz }));

/** Positionen nach einem Wechsel von Behandlung oder Verbrauchsland: Was es dort nicht gibt, bekommt den Normalsatz */
export function mitErlaubtemSatz<P extends MitSatz>(lines: readonly P[], treatment: TaxTreatment, land: string | undefined, leistungstag: string): P[] {
  if (!istOss(treatment)) return satzGesetzt(lines, TAX_RATES, TAX_RATES[0]);
  const saetze = ossSaetze(land, leistungstag);
  return saetze.length === 0 ? [...lines] : satzGesetzt(lines, saetze, saetze[0]!);
}

/** Sätze zur Auswahl an einer Position; ein gespeicherter, der am Leistungstag nicht mehr gilt, bleibt sichtbar */
export function satzAuswahl(treatment: TaxTreatment, details: OutgoingTaxDetails | null, leistungstag: string, satz: number) {
  const saetze: readonly number[] = istOss(treatment) ? ossSaetze(details?.foreignPlace?.country, leistungstag) : TAX_RATES;
  return [...new Set([...saetze, satz])].map((s) => ({ value: String(s), label: formatTaxRate(s) }));
}
