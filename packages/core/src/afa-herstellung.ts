import { ASSET_ACCOUNTS, type AssetMethod, type ScheduleAsset } from "./afa.ts";
import type { AssetAddition } from "./afa-nachtrag.ts";
import type { Cents } from "./money.ts";
import { datumDeutsch } from "./period.ts";
import type { Kontenrahmen } from "./posting.ts";

/*
 * Anlage im Bau (#3466): Ein Wirtschaftsgut, das über Monate aus mehreren Rechnungen hergestellt wird, sammelt seine Kosten bis
 * zur Fertigstellung auf dem Konto „im Bau“ und wird bis dahin nicht abgeschrieben. Jahr der Herstellung ist das Jahr der
 * Fertigstellung (§ 9a EStDV), die AfA läuft ab deren Monat (§ 7 Abs. 1 Satz 4 EStG, R 7.4 Abs. 1 Satz 1 und 5 EStR).
 * Fertiggestellt ist es, sobald es seiner Zweckbestimmung entsprechend genutzt werden kann (H 7.4 „Fertigstellung“ EStH).
 * Quellen: https://www.gesetze-im-internet.de/estdv_1955/__9a.html, https://www.gesetze-im-internet.de/estg/__7.html
 */

/**
 * Im Bau ist eine Anlage mit Konto im Bau und ohne Umbuchung der Fertigstellung. Dieselbe Bedingung steht als SQL in
 * apps/web/src/server/modules/buchhaltung/iab.ts (iabBestand und iabEuerWerte).
 */
export const isUnderConstruction = (asset: { constructionAccount: string | null; completionEntryId: string | null }): boolean =>
  asset.constructionAccount !== null && asset.completionEntryId === null;

/** GWG und Sammelposten setzt die Belegbuchung je Beleg fest (Konto und Wertgrenze); eine Anlage im Bau sammelt Kosten über mehrere */
export const constructionMethodIssues = (method: AssetMethod): string[] =>
  method === "gwg" || method === "sammelposten" ? ["Eine Anlage im Bau wird nicht als GWG oder Sammelposten abgeschrieben"] : [];

/** Ein Wechsel des Kontenrahmens ließe Kosten oder Umbuchung auf ein Konto des früheren buchen */
export const earlierChartIssue = (account: string): string => `Die Anlage steht auf Konto ${account} eines früheren Kontenrahmens`;

/** Konto im Bau aus einem früheren Kontenrahmen: weitere Kosten und Fertigstellung gehen dann nicht */
export const constructionAccountIssues = (constructionAccount: string, kontenrahmen: Kontenrahmen): string[] =>
  constructionAccount === ASSET_ACCOUNTS[kontenrahmen].imBau ? [] : [earlierChartIssue(constructionAccount)];

/**
 * Plan einer fertiggestellten Anlage im Bau: `acquisitionDate` ist der Tag der Fertigstellung, alle Kosten bis dahin sind
 * Herstellungskosten. Erst Kosten danach sind nachträgliche (afa-nachtrag.ts).
 */
export function asCompleted(asset: ScheduleAsset): ScheduleAsset {
  const additions = asset.additions ?? [];
  const bis = additions.filter((a) => a.date <= asset.acquisitionDate);
  if (bis.length === 0) return asset;
  return { ...asset, cost: asset.cost + bis.reduce((s, a) => s + a.amount, 0), additions: additions.filter((a) => !bis.includes(a)) };
}

/** Herstellungskosten bis heute: die Kosten des ersten Belegs und aller weiteren */
export const constructionCost = (cost: Cents, additions: readonly Pick<AssetAddition, "amount">[]): Cents => additions.reduce((s, a) => s + a.amount, cost);

/** Letzter Tag mit Kosten an der Anlage im Bau */
export const lastCostDate = (erster: string, additions: readonly Pick<AssetAddition, "date">[]): string =>
  [erster, ...additions.map((a) => a.date)].sort().at(-1)!;

/** Was gegen die Fertigstellung spricht; leer = in Ordnung */
export function completionIssues({
  datum,
  heute,
  ersteKosten,
  additions,
  method,
}: {
  datum: string;
  /** Heute (germanDay); fertig ist eine Anlage erst, wenn sie genutzt werden kann */
  heute: string;
  ersteKosten: string;
  additions: readonly Pick<AssetAddition, "date">[];
  method: AssetMethod;
}): string[] {
  const issues: string[] = datum > heute ? ["Die Fertigstellung liegt in der Zukunft; trag sie ein, sobald die Anlage genutzt werden kann"] : [];
  const letzte = lastCostDate(ersteKosten, additions);
  // Kosten nach der Fertigstellung wären nachträgliche Herstellungskosten; sie stehen aber schon auf dem Konto im Bau
  if (datum < letzte) issues.push(`Die Fertigstellung liegt vor den letzten Kosten vom ${datumDeutsch(letzte)}`);
  return [...issues, ...constructionMethodIssues(method), ...(method === "elektro" ? [ELEKTRO_NUR_ANGESCHAFFT] : [])];
}

/**
 * § 7 Abs. 2a Satz 1 EStG gilt für Elektrofahrzeuge, die „angeschafft worden sind“, und rechnet mit den Anschaffungskosten;
 * hergestellte nennt er nicht. Die degressive AfA nach § 7 Abs. 2 EStG („angeschafft oder hergestellt“) bleibt wählbar, ebenso GWG
 * und Sammelposten nach § 6 Abs. 2 und 2a EStG (Jahr der Herstellung), die constructionMethodIssues aus anderem Grund ausschließt.
 * Quelle: https://www.gesetze-im-internet.de/estg/__7.html
 */
export const ELEKTRO_NUR_ANGESCHAFFT =
  "Die AfA für Elektrofahrzeuge (§ 7 Abs. 2a EStG) gibt es nur für angeschaffte Fahrzeuge, eine Anlage im Bau ist hergestellt";
