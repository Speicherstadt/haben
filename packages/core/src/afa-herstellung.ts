import type { AssetMethod, ScheduleAsset } from "./afa.ts";
import type { AssetAddition } from "./afa-nachtrag.ts";
import type { Cents } from "./money.ts";
import { datumDeutsch } from "./period.ts";

/*
 * Anlage im Bau (#3466): Ein Wirtschaftsgut, das über Monate aus mehreren Rechnungen hergestellt wird, sammelt seine Kosten bis
 * zur Fertigstellung auf dem Konto „im Bau“ und wird bis dahin nicht abgeschrieben. Jahr der Herstellung ist das Jahr der
 * Fertigstellung (§ 9a EStDV), die AfA läuft ab deren Monat (§ 7 Abs. 1 Satz 4 EStG, R 7.4 Abs. 1 Satz 1 und 5 EStR).
 * Fertiggestellt ist es, sobald es seiner Zweckbestimmung entsprechend genutzt werden kann (H 7.4 „Fertigstellung“ EStH).
 * Quellen: https://www.gesetze-im-internet.de/estdv_1955/__9a.html, https://www.gesetze-im-internet.de/estg/__7.html
 */

/**
 * Plan einer fertiggestellten Anlage im Bau: `acquisitionDate` ist der Tag der Fertigstellung, alle Kosten bis dahin sind
 * Herstellungskosten. Erst Kosten danach sind nachträgliche (afa-nachtrag.ts).
 */
export function alsHergestellt(asset: ScheduleAsset): ScheduleAsset {
  const additions = asset.additions ?? [];
  const bis = additions.filter((a) => a.date <= asset.acquisitionDate);
  if (bis.length === 0) return asset;
  return { ...asset, cost: asset.cost + bis.reduce((s, a) => s + a.amount, 0), additions: additions.filter((a) => !bis.includes(a)) };
}

/** Herstellungskosten bis heute: die Kosten des ersten Belegs und aller weiteren */
export const herstellungskosten = (cost: Cents, additions: readonly Pick<AssetAddition, "amount">[]): Cents => additions.reduce((s, a) => s + a.amount, cost);

/** Letzter Tag mit Kosten an der Anlage im Bau */
export const letzteKosten = (erster: string, additions: readonly Pick<AssetAddition, "date">[]): string =>
  additions.reduce((tag, a) => (a.date > tag ? a.date : tag), erster);

/**
 * Was gegen die Fertigstellung spricht; leer = in Ordnung. GWG und Sammelposten setzen Haben bei der Belegbuchung fest
 * (Konto und Wertgrenze je Beleg); eine Anlage im Bau sammelt dagegen Kosten über mehrere Belege.
 */
export function fertigstellungIssues({
  datum,
  ersteKosten,
  additions,
  method,
}: {
  datum: string;
  ersteKosten: string;
  additions: readonly Pick<AssetAddition, "date">[];
  method: AssetMethod;
}): string[] {
  const issues: string[] = [];
  const letzte = letzteKosten(ersteKosten, additions);
  // Kosten nach der Fertigstellung wären nachträgliche Herstellungskosten; sie stehen aber schon auf dem Konto im Bau
  if (datum < letzte) issues.push(`Die Fertigstellung liegt vor den letzten Kosten vom ${datumDeutsch(letzte)}`);
  if (method === "gwg" || method === "sammelposten") issues.push("Eine Anlage im Bau wird nicht als GWG oder Sammelposten abgeschrieben");
  return issues;
}
