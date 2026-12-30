import {
  type Cents,
  deutscherSatz,
  euSchwelleUeberschritten,
  formatTaxRate,
  istOss,
  kalenderjahr,
  ossBelegProbleme,
  type OssFirma,
  ossSaetze,
  ossTeilnahmeProblem,
  type OutgoingTaxDetails,
  schwelleVerzichtet,
  TAX_RATES,
  type TaxTreatment,
} from "@haben/core";

/* One-Stop-Shop im Rechnungseditor (#3657): wann er zur Wahl steht und welche Sätze eine Position dann hat. Regeln und Quellen: packages/core/src/oss-saetze.ts */

/** Einstellungen der Firma und der Stand zur Schwelle im laufenden Kalenderjahr und in den beiden daneben */
export interface OssKontext extends OssFirma {
  stand: { jahr: number; vorjahr: Cents; laufend: Cents }[];
}

/** Der One-Stop-Shop an einer Rechnung, wie ihn die Steuerfelder zeigen */
export interface OssWahl {
  /** Warum die Behandlungen nicht zur Wahl stehen; null = wählbar */
  gesperrt: string | null;
  /** Derselbe Satz als Fehler, wenn eine schon gewählt ist; null, wenn erst das Festschreiben die Schwelle prüfen kann */
  fehler: string | null;
  /** Auf die Schwelle verzichtet (schwelleVerzichtet) */
  verzicht: boolean;
  leistungstag: string;
}

/** Ohne den Stand zur Schwelle, etwa für „vertrieb“ (#607): sperren, aber nichts über die Umsätze behaupten */
const SCHWELLE_UNBEKANNT = "Ob die Umsätze über der Schwelle von 10.000 € liegen, ist hier nicht bekannt; die Behandlung wählt, wer die Buchhaltung sieht";

/** Steht der One-Stop-Shop für diese Rechnung zur Wahl? Dieselben Regeln und Sätze wie beim Festschreiben (ossProbleme) */
export function ossWahl(
  oss: OssKontext | null | undefined,
  { leistungstag, netto, variant, currency }: { leistungstag: string; netto: Cents; variant: string | null; currency: string },
): OssWahl {
  const firma = oss ?? { ossSeit: null, ossOhneSchwelle: false };
  const stand = oss?.stand.find((s) => s.jahr === kalenderjahr(leistungstag));
  const [beleg] = ossBelegProbleme({ variant, currency });
  const fehler = ossTeilnahmeProblem(firma, leistungstag, stand === undefined || euSchwelleUeberschritten(stand, netto)) ?? beleg ?? null;
  const verzicht = schwelleVerzichtet(firma, leistungstag);
  return { gesperrt: fehler ?? (stand || verzicht ? null : SCHWELLE_UNBEKANNT), fehler, verzicht, leistungstag };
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
