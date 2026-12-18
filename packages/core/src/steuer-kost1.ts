import type { Cents } from "./money.ts";
import { euerKostenanteile } from "./euer-kostenanteile.ts";
import type { PostingLine } from "./posting.ts";

/** Ein Betrag je KOST1; `null` ist die Gruppe ohne Kostenstelle */
export interface Kost1Betrag {
  kost1: string | null;
  betrag: Cents;
}

/**
 * Teilt `betrag` nach `gewichte` (je KOST1 zusammengefasst, null ist eine eigene Gruppe, #484). Dieselbe Rechnung wie bei
 * den EÜR-Kostenanteilen (euerKostenanteile): kaufmännisch auf den kumulierten Stand gerundet, die Schlüssel sortiert, die
 * Summe exakt. Die Reihenfolge der Gewichte spielt keine Rolle, einen festen Empfänger des Rests gibt es nicht.
 *
 * Gibt es keine Gewichte oder ergeben sie zusammen 0, bleibt der Betrag ohne Kostenstelle, wie ohne diese Teilung.
 */
export function nachKost1(betrag: Cents, gewichte: readonly Kost1Betrag[]): Kost1Betrag[] {
  const teile = euerKostenanteile(
    gewichte.map(({ kost1, betrag: gewicht }) => ({ kost1, kost2: null, betrag: gewicht })),
    betrag,
  );
  if (!teile) return [{ kost1: null, betrag }];
  return teile.map(({ kost1, betrag: anteil }) => ({ kost1, betrag: anteil }));
}

/**
 * Fasst Beträge je KOST1 zusammen (Reihenfolge des ersten Auftretens). Was `summe` über die Beträge hinaus fehlt oder
 * zu viel ist, geht auf die Gruppe ohne Kostenstelle, damit die Summe der Zeilen immer `summe` bleibt.
 */
export function summeJeKost1(beitraege: readonly Kost1Betrag[], summe: Cents): Kost1Betrag[] {
  const betraege = new Map<string | null, number>();
  for (const { kost1, betrag } of beitraege) betraege.set(kost1 ?? null, (betraege.get(kost1 ?? null) ?? 0) + betrag);
  const rest = summe - [...betraege.values()].reduce((s, b) => s + b, 0);
  if (rest !== 0) betraege.set(null, (betraege.get(null) ?? 0) + rest);
  return [...betraege].map(([kost1, betrag]) => ({ kost1, betrag })).filter(({ betrag }) => betrag !== 0);
}

/**
 * Die Zeilen einer Steuer, eine je KOST1-Teil (ohne die Teile mit 0). KOST1 steht nur an Teilen mit Kostenstelle, KOST2
 * bleibt leer. Mehrere Teile tragen den Index ihres Satzes als `euerGruppierung`, damit die EÜR die Steuer weiter als eine
 * Zeile rundet; ein einzelner Teil bleibt eine Zeile wie ohne Kostenstelle.
 */
export function steuerzeilen(teile: readonly Kost1Betrag[], satzIndex: number, zeile: (betrag: Cents) => PostingLine): PostingLine[] {
  const nichtLeer = teile.filter(({ betrag }) => betrag !== 0);
  return nichtLeer.map(({ kost1, betrag }) => ({
    ...zeile(betrag),
    ...(kost1 ? { kost1 } : {}),
    ...(nichtLeer.length > 1 ? { euerGruppierung: satzIndex } : {}),
  }));
}
