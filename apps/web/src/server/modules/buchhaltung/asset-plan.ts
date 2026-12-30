import {
  asCompleted,
  AssetError,
  costUntil,
  depreciationSchedule,
  wirtschaftsjahrNummer,
  type Cents,
  type ScheduleAsset,
  type ScheduleYear,
} from "@haben/core";
import type { Asset, AssetRow } from "./assets.ts";

/** Stand einer Anlage im Bau (#3466, asset-bau.ts) */
type Bau = Pick<AssetRow, "constructionAccount" | "constructionStart" | "completionEntryId" | "acquisitionDate">;

/** Ob die Anlage noch im Bau ist */
export const imBau = (asset: Pick<Bau, "constructionAccount" | "completionEntryId">): boolean => Boolean(asset.constructionAccount) && !asset.completionEntryId;

/** Ob die Anlage am Ende des Wirtschaftsjahres im Bau stand: nach den ersten Kosten und vor dem Jahr der Fertigstellung */
export function underConstructionIn(asset: Bau, year: number, beginnMonat: number): boolean {
  if (!asset.constructionStart || wirtschaftsjahrNummer(asset.constructionStart, beginnMonat) > year) return false;
  return !asset.completionEntryId || wirtschaftsjahrNummer(asset.acquisitionDate, beginnMonat) > year;
}

/** Zeile einer Anlage im Bau im Verzeichnis: Kosten zu Beginn des Wirtschaftsjahres, Zugang des Jahres und Kosten am Ende */
export function constructionRow(asset: Asset, year: number, beginnMonat: number): { opening: Cents; addition: Cents; closing: Cents } {
  const opening = wirtschaftsjahrNummer(asset.constructionStart!, beginnMonat) < year ? costUntil({ ...asset, beginnMonat }, year - 1) : 0;
  const closing = costUntil({ ...asset, beginnMonat }, year);
  return { opening, addition: closing - opening, closing };
}

/**
 * Plan einer Anlage; `beginnMonat` ist der Beginn des Wirtschaftsjahres der Firma (#2880), die Jahre im Plan Wirtschaftsjahre.
 * Bei einer fertiggestellten Anlage im Bau sind alle Kosten bis zur Fertigstellung Herstellungskosten (asCompleted).
 */
export function scheduleInput(asset: Asset, { beginnMonat, herabsetzung = 0 }: { beginnMonat: number; herabsetzung?: number | undefined }): ScheduleAsset {
  const input: ScheduleAsset = {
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
    additions: asset.additions,
  };
  return asset.completionEntryId ? asCompleted(input) : input;
}

type PlanOptionen = { beginnMonat: number; tax?: boolean; herabsetzung?: number | undefined };

/**
 * Plan bis mindestens untilYear: Mit Erinnerungswert hat jedes Jahr bis dahin seine Zeile mit 1 € Buchwert. Jahre sind
 * Wirtschaftsjahre mit Beginn `beginnMonat` (#2880). Lässt er sich nicht rechnen, ist er leer und `fehler` nennt den Grund.
 */
export function planDerAnlage(asset: Asset, untilYear: number, { beginnMonat, tax = false, herabsetzung = 0 }: PlanOptionen) {
  // Im Bau keine AfA (§ 7 Abs. 1 Satz 4 EStG): Der Plan beginnt mit der Fertigstellung
  if (imBau(asset)) return { schedule: [] as ScheduleYear[], fehler: null };
  try {
    const schedule = depreciationSchedule(
      { ...scheduleInput(asset, { beginnMonat, herabsetzung: tax ? herabsetzung : 0 }), specialDepreciation: tax ? asset.specialDepreciation : undefined },
      untilYear,
    );
    return { schedule, fehler: null };
  } catch (error) {
    if (!(error instanceof AssetError || error instanceof RangeError)) throw error;
    // RangeError: Vor #3804 vertippte Tage (etwa im Jahr 9999) kann der Kalender nicht rechnen
    const fehler = error instanceof AssetError ? error.message : "Ein Datum der Anlage liegt außerhalb des Kalenders";
    return { schedule: [] as ScheduleYear[], fehler };
  }
}

/** Die Zeilen des Plans für Auswertungen; warum er leer ist, steht an der Anlage in `afaPlanFehler` (yearPlan, listAssets) */
export const scheduleOf = (asset: Asset, untilYear: number, optionen: PlanOptionen): ScheduleYear[] => planDerAnlage(asset, untilYear, optionen).schedule;

/** Ob die Anlage in diesem Wirtschaftsjahr zählt: schon angeschafft bzw. übernommen und nicht in einem früheren Jahr abgegangen */
export function zaehltImJahr(asset: Asset, year: number, beginnMonat: number): boolean {
  const { method, acquisitionDate, openingDate, disposalDate } = asset;
  if (imBau(asset)) return false;
  const start = openingDate ?? acquisitionDate;
  // Der Sammelposten läuft trotz Abgang weiter (§ 6 Abs. 2a Satz 3 EStG)
  const abgegangen = method !== "sammelposten" && disposalDate !== null && disposalDate >= start && wirtschaftsjahrNummer(disposalDate, beginnMonat) < year;
  return !abgegangen && wirtschaftsjahrNummer(start, beginnMonat) <= year;
}

/** Je Anlage mit nicht berechenbarem Plan Name und Grund, ohne Doppelte */
export const afaPlanFehlerListe = (assets: readonly { name: string; afaPlanFehler: string | null }[]): string[] => [
  ...new Set(assets.flatMap((a) => (a.afaPlanFehler ? [`„${a.name}“: ${a.afaPlanFehler}`] : []))),
];

/** Feld der Anlage EÜR und des Bilanzgewinns; ohne Fehler fehlt es, gespeicherte Stände bleiben gleich */
export function afaPlanFehlerFeld(assets: Parameters<typeof afaPlanFehlerListe>[0]): { afaPlanFehler?: string[] } {
  const fehler = afaPlanFehlerListe(assets);
  return fehler.length > 0 ? { afaPlanFehler: fehler } : {};
}
