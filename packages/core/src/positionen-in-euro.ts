import { bruttoAnteile, bruttoAnteileNachBetrag, type NettoSteuer } from "./beleg-anteile.ts";
import { allocateSplitTax } from "./document-split.ts";
import { PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import { roundHalfAwayFromZero, type BasisPoints, type Cents } from "./money.ts";
import { flaechenSatz, type Allocation } from "./privatanteil-flaeche.ts";
import { bruttoDerEntnahme, privatanteilInProzent } from "./privatanteile.ts";
import { distribute } from "./rabatt.ts";

type Position = {
  category: string | null;
  taxRate: BasisPoints;
  net: Cents;
  tax?: Cents | null;
  originalNet?: Cents | null;
  parentId?: number | null;
  allocation?: Allocation | null;
};
type Satz = NettoSteuer & { taxRate: BasisPoints };

/** Eine abgespaltene Entnahme behält ihre eigene Steuer, die übrigen Positionen teilen sich den Rest (#1976). */
export function mitSatzsteuer<P extends Position>(positionen: readonly P[], saetze: readonly Satz[]): (Omit<P, "tax"> & { tax: Cents })[] {
  const verteilt = allocateSplitTax(
    positionen.map((p) => ({ category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(p.tax != null ? { tax: p.tax } : {}) })),
    [...saetze],
  );
  return positionen.map((p, i) => ({ ...p, tax: verteilt[i]!.tax }));
}

function privatanteilInEuro(position: Position, original: NettoSteuer, euro: NettoSteuer): NettoSteuer {
  const net = position.originalNet ?? position.net;
  if (!original.net || net === original.net) return net === 0 ? { net: 0, tax: 0 } : euro;
  const tax = roundHalfAwayFromZero((original.tax * net) / original.net);
  const prozent = position.allocation ? flaechenSatz(position.allocation).privat : privatanteilInProzent(original, { net, tax }, true);
  if (prozent !== null) return bruttoAnteile(euro, prozent).private;
  return bruttoAnteileNachBetrag(euro, bruttoDerEntnahme(original, net), original.net + original.tax).private;
}

/**
 * Erst die Beträge des Satzes auf die ganzen Positionen verteilen, dann eine verknüpfte Entnahme nach B2 vom Euro-Brutto
 * abspalten. Für freie Entnahmen gilt weiter die Verteilung nach Netto (#2470, docs/adr/privatanteil-rundung.md).
 */
export function positionenInEuro<P extends Position>(positionen: readonly P[], saetze: readonly (Satz & { originalTax: Cents | null })[]) {
  const ergebnis = positionen.map((p): Omit<P, "net" | "tax"> & { net: Cents; tax: Cents | null } => ({ ...p, net: 0, tax: null }));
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
      const privat = privatanteilInEuro(positionen[kind]!, { net: gewichte[k]!, tax: belegsteuer[k]! }, { net: netto[k]!, tax: steuer[k]! });
      ergebnis[i]!.net -= privat.net;
      Object.assign(ergebnis[kind]!, privat);
    }
  }
  return mitSatzsteuer(ergebnis, saetze);
}
