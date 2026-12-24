import { AssetError, assetDateIssue, depreciationSchedule, wirtschaftsjahrNummer, type ScheduleAsset, type ScheduleYear } from "@haben/core";
import type { Asset } from "./assets.ts";

/** Plan einer Anlage; `beginnMonat` ist der Beginn des Wirtschaftsjahres der Firma (#2880), die Jahre im Plan Wirtschaftsjahre */
export function scheduleInput(asset: Asset, { beginnMonat, herabsetzung = 0 }: { beginnMonat: number; herabsetzung?: number | undefined }): ScheduleAsset {
  return {
    beginnMonat,
    acquisitionDate: asset.acquisitionDate,
    cost: asset.cost - herabsetzung,
    method: asset.method,
    kind: asset.kind,
    usefulLifeMonths: asset.usefulLifeMonths,
    degressiveRate: asset.degressiveRate,
    linearFromYear: asset.linearFromYear,
    memoValue: asset.memoValue,
    opening: asset.openingDate ? { date: asset.openingDate, bookValue: asset.openingBookValue! } : null,
    disposalDate: asset.disposalDate,
  };
}

type PlanOptionen = { beginnMonat: number; tax?: boolean; herabsetzung?: number | undefined };

/**
 * Plan bis mindestens untilYear: Mit Erinnerungswert hat jedes Jahr bis dahin seine Zeile mit 1 € Buchwert. Jahre sind
 * Wirtschaftsjahre mit Beginn `beginnMonat` (#2880). Lässt er sich nicht rechnen, ist er leer und `problem` nennt den Grund.
 */
function planOf(asset: Asset, untilYear: number, { beginnMonat, tax = false, herabsetzung = 0 }: PlanOptionen) {
  try {
    const schedule = depreciationSchedule(
      { ...scheduleInput(asset, { beginnMonat, herabsetzung: tax ? herabsetzung : 0 }), specialDepreciation: tax ? asset.specialDepreciation : undefined },
      untilYear,
    );
    return { schedule, problem: null };
  } catch (error) {
    // Vor #3804 vertippte Tage (etwa im Jahr 9999) kann der Kalender nicht rechnen
    const zuSpaet = error instanceof RangeError ? (assetDateIssue(asset.acquisitionDate) ?? assetDateIssue(asset.openingDate)) : null;
    const problem = error instanceof AssetError ? error.message : zuSpaet;
    if (problem === null) throw error;
    return { schedule: [] as ScheduleYear[], problem };
  }
}

/** Die Zeilen des Plans für Auswertungen; warum er leer ist, steht an der Anlage in `planProblem` (yearPlan, listAssets) */
export const scheduleOf = (asset: Asset, untilYear: number, optionen: PlanOptionen): ScheduleYear[] => planOf(asset, untilYear, optionen).schedule;

/** Ob die Anlage in diesem Wirtschaftsjahr zählt: schon angeschafft bzw. übernommen und nicht in einem früheren Jahr abgegangen */
function zaehltImJahr({ method, acquisitionDate, openingDate, disposalDate }: Asset, year: number, beginnMonat: number): boolean {
  const start = openingDate ?? acquisitionDate;
  // Der Sammelposten läuft trotz Abgang weiter (§ 6 Abs. 2a Satz 3 EStG)
  const abgegangen = method !== "sammelposten" && disposalDate !== null && disposalDate >= start && wirtschaftsjahrNummer(disposalDate, beginnMonat) < year;
  return !abgegangen && wirtschaftsjahrNummer(start, beginnMonat) <= year;
}

/**
 * Warum der Plan einer Anlage, die im Jahr zählt, nicht zu rechnen ist; null = er geht. In GmbH und UG (`tax` false) zählt
 * mit Sonder-AfA auch der steuerliche Plan.
 */
export function planProblemImJahr(asset: Asset, year: number, optionen: PlanOptionen): string | null {
  if (!zaehltImJahr(asset, year, optionen.beginnMonat)) return null;
  const { problem } = planOf(asset, year, optionen);
  if (problem || optionen.tax || asset.specialDepreciation.length === 0) return problem;
  return planOf(asset, year, { ...optionen, tax: true }).problem;
}

/** Je Anlage mit nicht berechenbarem Plan Name und Grund */
export const planFehler = (assets: readonly { name: string; planProblem: string | null }[]): string[] =>
  assets.flatMap((a) => (a.planProblem ? [`„${a.name}“: ${a.planProblem}`] : []));

/** Feld der Anlage EÜR und des Bilanzgewinns; ohne Fehler fehlt es, gespeicherte Stände bleiben gleich */
export function planProbleme(assets: Parameters<typeof planFehler>[0]): { planProbleme?: string[] } {
  const probleme = planFehler(assets);
  return probleme.length > 0 ? { planProbleme: probleme } : {};
}
