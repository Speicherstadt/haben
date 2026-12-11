import {
  allocateSplitTax,
  bruttoAnteile,
  bruttoAnteileNachBetrag,
  bruttoDerEntnahme,
  distribute,
  flaechenSatz,
  privatanteilInProzent,
  roundHalfAwayFromZero,
  type NettoSteuer,
  type Cents,
  type BasisPoints,
  type ExpenseCategory,
  PRIVATENTNAHME,
} from "@haben/core";
import { UserError } from "../../errors.ts";
import type { NeuePosition } from "./positionen.ts";

/**
 * Positionen mit Euro-Netto: die Steuer des Satzes verteilt allocateSplitTax nach Netto (#1976). Eine Entnahme mit eigener
 * Steuer (`tax`, vom Brutto abgespalten, #1975) behält sie, der Betrieb trägt den Rest.
 */
export function mitSteuer(
  positionen: readonly PositionMitOptionalerSteuer[],
  euro: readonly { taxRate: BasisPoints; net: Cents; tax: Cents }[],
): NeuePosition[] {
  if (positionen.some((p) => p.tax != null && p.category !== PRIVATENTNAHME)) {
    throw new UserError("Eine eigene Steuer gibt es nur an einer Privatentnahme; die Steuer der übrigen Positionen verteilt Haben.");
  }
  const verteilt = allocateSplitTax(
    positionen.map((p) => ({ category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(p.tax != null ? { tax: p.tax } : {}) })),
    euro.map(({ taxRate, net, tax }) => ({ taxRate, net, tax })),
  );
  return positionen.map((p, i) => ({ ...p, tax: verteilt[i]!.tax }));
}

type PositionMitOptionalerSteuer = Omit<NeuePosition, "tax"> & { tax?: Cents | null };

function privateEuro(position: PositionMitOptionalerSteuer, original: NettoSteuer, euro: NettoSteuer): NettoSteuer {
  const net = position.originalNet ?? position.net;
  if (!original.net || net === original.net) return net === 0 ? { net: 0, tax: 0 } : euro;
  const tax = roundHalfAwayFromZero((original.tax * net) / original.net);
  const prozent = position.allocation ? flaechenSatz(position.allocation).privat : privatanteilInProzent(original, { net, tax }, true);
  if (prozent !== null) return bruttoAnteile(euro, prozent).private;
  return bruttoAnteileNachBetrag(euro, bruttoDerEntnahme(original, net), original.net + original.tax).private;
}

/** Erst die Beträge des Satzes auf ganze Positionen verteilen, dann eine verknüpfte Entnahme vom Euro-Brutto abspalten. */
export function positionenInEuro(
  positionen: readonly PositionMitOptionalerSteuer[],
  saetze: readonly (NettoSteuer & { taxRate: BasisPoints; originalTax: Cents | null })[],
): NeuePosition[] {
  const ergebnis = positionen.map((p): PositionMitOptionalerSteuer => ({ ...p, net: 0, tax: null }));
  const lautBeleg = (i: number) => positionen[i]!.originalNet ?? positionen[i]!.net;
  for (const satz of saetze) {
    const indices = positionen.flatMap((p, i) => (p.taxRate === satz.taxRate ? [i] : []));
    const kinder = new Map<number, number>();
    for (const i of indices) {
      const p = positionen[i]!;
      const ziel = (p.parentId ?? 0) - 1;
      const eltern = positionen[ziel];
      if (p.category === PRIVATENTNAHME && eltern && eltern.taxRate === satz.taxRate && eltern.category !== PRIVATENTNAHME && !kinder.has(ziel))
        kinder.set(ziel, i);
    }
    const verknuepft = new Set(kinder.values());
    const gruppen = indices.filter((i) => !verknuepft.has(i));
    const gewichte = gruppen.map((i) => lautBeleg(i) + (kinder.has(i) ? lautBeleg(kinder.get(i)!) : 0));
    const netto = distribute(satz.net, gewichte);
    const steuer = distribute(satz.tax, gewichte);
    const belegsteuer = distribute(satz.originalTax ?? 0, gewichte);
    for (const [k, i] of gruppen.entries()) {
      ergebnis[i]!.net = netto[k]!;
      const kind = kinder.get(i);
      if (kind === undefined) continue;
      const privat = privateEuro(positionen[kind]!, { net: gewichte[k]!, tax: belegsteuer[k]! }, { net: netto[k]!, tax: steuer[k]! });
      ergebnis[i]!.net -= privat.net;
      Object.assign(ergebnis[kind]!, privat);
    }
  }
  return mitSteuer(ergebnis, saetze);
}
