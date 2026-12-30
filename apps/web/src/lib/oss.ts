import {
  type Cents,
  deutscherSatz,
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

/**
 * Positionen nach einem Wechsel in den One-Stop-Shop, heraus oder in ein anderes Verbrauchsland. Dort bekommt jede den Normalsatz,
 * auch wenn es ihren bisherigen Satz gibt: 19 % sind in der Slowakei ein ermäßigter Satz. Zurück bleiben nur die deutschen Sätze.
 */
export function mitErlaubtemSatz<P extends MitSatz>(lines: readonly P[], treatment: TaxTreatment, land: string | undefined, leistungstag: string): P[] {
  if (!istOss(treatment)) return lines.map((line) => ({ ...line, taxRate: deutscherSatz(line.taxRate) }));
  const [normalsatz] = ossSaetze(land, leistungstag);
  return lines.map((line) => ({ ...line, taxRate: normalsatz ?? line.taxRate }));
}

/** Satz, mit dem eine Position beginnt: der feste der Behandlung, im One-Stop-Shop der Normalsatz des Landes; null = frei, etwa der des Artikels */
export function satzVorgabe(editor: {
  fixedRate: number | null;
  taxTreatment: TaxTreatment;
  taxDetails: OutgoingTaxDetails | null;
  leistungstag: string;
}): number | null {
  if (!istOss(editor.taxTreatment)) return editor.fixedRate;
  return ossSaetze(editor.taxDetails?.foreignPlace?.country, editor.leistungstag)[0] ?? null;
}

/** Sätze zur Auswahl an einer Position; ein gespeicherter, der am Leistungstag nicht mehr gilt, bleibt sichtbar */
export function satzAuswahl(treatment: TaxTreatment, details: OutgoingTaxDetails | null, leistungstag: string, satz: number) {
  const saetze: readonly number[] = istOss(treatment) ? ossSaetze(details?.foreignPlace?.country, leistungstag) : TAX_RATES;
  return [...new Set([...saetze, satz])].map((s) => ({ value: String(s), label: formatTaxRate(s) }));
}
