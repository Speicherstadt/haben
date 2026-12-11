import { ELEKTRO_STAFFEL, elektroCumulative, MEMO_VALUE } from "./afa-methoden.ts";
import { AssetError } from "./afa-sonder.ts";
import type { ScheduleAsset, ScheduleYear } from "./afa.ts";
import type { Cents } from "./money.ts";

export const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/** Ende des Plans: Buchwert 0, beim Erinnerungswert das letzte gewünschte Jahr ohne ausstehenden Abgang */
export function planEnds(closing: Cents, memo: Cents, year: number, disposalYear: number | null, untilYear: number | undefined): boolean {
  if (closing === 0 || year >= 2200) return true;
  return closing <= memo && disposalYear === null && year >= (untilYear ?? year);
}

/** AfA eines Jahres vor der Begrenzung auf den Buchwert, und ob die degressive AfA ab diesem Jahr linear ist */
interface YearAmount {
  amount: Cents;
  linear: boolean;
}

/**
 * Degressive und Elektro-AfA, Jahr für Jahr vom Buchwert aus.
 * - Degressiv: Satz × Buchwert am Jahresanfang × Monate / 12, im Anschaffungs- und im Abgangsjahr zeitanteilig
 *   (§ 7 Abs. 2 Satz 3 i. V. m. Abs. 1 Satz 4 EStG; R 7.4 Abs. 8 EStR). Linear (Buchwert / Restnutzungsdauer) ab dem
 *   Jahr, in dem das mindestens so viel ist, oder ab linearFromYear, danach nie zurück (§ 7 Abs. 3 EStG).
 * - Elektro: Staffel nach § 7 Abs. 2a EStG ohne Zwölftelung im Anschaffungsjahr (Satz 3); im Abgangsjahr zeitanteilig
 *   bis zum Abgangsmonat (R 7.4 Abs. 8 EStR, konservativ wie bei der linearen AfA).
 */
export function stepSchedule(
  asset: ScheduleAsset,
  untilYear: number | undefined,
  regularSchedule: (asset: ScheduleAsset, untilYear?: number) => ScheduleYear[],
): ScheduleYear[] {
  const start = asset.opening?.date ?? asset.acquisitionDate;
  const firstYear = Number(start.slice(0, 4));
  const acquisitionYear = Number(asset.acquisitionDate.slice(0, 4));
  const disposalMonth = asset.disposalDate ? monthIndex(asset.disposalDate) : null;
  const disposalYear = asset.disposalDate ? Number(asset.disposalDate.slice(0, 4)) : null;
  const memo = asset.memoValue ? MEMO_VALUE : 0;
  const specialEntries = new Map(asset.specialDepreciation?.filter(({ amount }) => amount > 0).map(({ year, amount }) => [year, amount]));
  const hasSpecialDepreciation = specialEntries.size > 0;
  const endYear = acquisitionYear + 4;
  const regularPlan = hasSpecialDepreciation ? stepSchedule({ ...asset, specialDepreciation: undefined }, endYear, regularSchedule) : [];

  const elektro = (year: number, available: Cents): Cents => {
    const k = year - acquisitionYear;
    const planned = k >= ELEKTRO_STAFFEL.length - 1 ? available - memo : elektroCumulative(asset.cost, k) - elektroCumulative(asset.cost, k - 1);
    const months = disposalYear === year ? disposalMonth! - year * 12 + 1 : 12;
    return Math.round((planned * months) / 12);
  };
  // `linear`: schon in einem früheren Jahr zur linearen gewechselt, danach nie zurück (§ 7 Abs. 3 EStG)
  const degressive = (year: number, available: Cents, linear: boolean): YearAmount => {
    const firstMonth = Math.max(year * 12, monthIndex(start));
    const months = Math.min(year * 12 + 11, disposalMonth ?? Infinity) - firstMonth + 1;
    const remaining = asset.usefulLifeMonths! - (firstMonth - monthIndex(asset.acquisitionDate));
    if (months <= 0) return { amount: 0, linear };
    if (remaining <= months) return { amount: available - memo, linear };
    const linearAmount = Math.round((available * months) / remaining);
    const degressiveAmount = Math.round((available * asset.degressiveRate! * months) / 120_000);
    const switched = linear || (asset.linearFromYear != null && year >= asset.linearFromYear) || linearAmount >= degressiveAmount;
    if (!switched) return { amount: degressiveAmount, linear: false };
    // Eine Sonder-AfA verändert die lineare Bemessungsgrundlage erst nach dem Begünstigungszeitraum.
    return { amount: hasSpecialDepreciation ? (regularPlan.find((row) => row.year === year)?.depreciation ?? 0) : linearAmount, linear: true };
  };
  const amount = (year: number, available: Cents, linear: boolean): YearAmount =>
    asset.method === "elektro" ? { amount: elektro(year, available), linear } : degressive(year, available, linear);

  // Jedes Jahr beginnt beim Buchwert am Ende des Vorjahres; planEnds endet spätestens 2200, so bleibt die Tiefe klein
  const rowsFrom = (year: number, bookValue: Cents, linear: boolean): ScheduleYear[] => {
    // § 7a Abs. 9 EStG: https://www.gesetze-im-internet.de/estg/__7a.html
    if (hasSpecialDepreciation && year > endYear) {
      const opening = { date: `${year}-01-01`, bookValue };
      return regularSchedule({ ...asset, method: "linear", degressiveRate: null, linearFromYear: null, specialDepreciation: undefined, opening }, untilYear);
    }
    const addition = !asset.opening && year === firstYear ? asset.cost : 0;
    const available = bookValue + addition;
    const regular = amount(year, available, linear);
    const depreciation = Math.max(0, Math.min(regular.amount, available - memo));
    // Die degressive AfA des Folgejahres beginnt beim geminderten Buchwert (§ 7 Abs. 2 Satz 2 EStG).
    const specialDepreciation = specialEntries.get(year) ?? 0;
    specialEntries.delete(year);
    if (specialDepreciation > 0 && specialDepreciation > available - depreciation - memo)
      throw new AssetError("Sonder-AfA überschreitet den verfügbaren Buchwert");
    const remaining = available - depreciation - specialDepreciation;
    const isDisposal = disposalYear === year;
    const disposal = isDisposal ? remaining : 0;
    const closing = isDisposal ? 0 : remaining;
    const row = { year, opening: bookValue, addition, depreciation, disposal, closing, ...(hasSpecialDepreciation ? { specialDepreciation } : {}) };
    return planEnds(closing, memo, year, disposalYear, untilYear) ? [row] : [row, ...rowsFrom(year + 1, closing, regular.linear)];
  };

  const rows = rowsFrom(firstYear, asset.opening ? asset.opening.bookValue : 0, false);
  if (specialEntries.size > 0) throw new AssetError("Für die Sonder-AfA fehlt im angegebenen Wirtschaftsjahr ein verfügbarer Buchwert");
  return rows;
}
