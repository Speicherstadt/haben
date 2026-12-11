import { bruttoAnteile, bruttoAnteileNachBetrag, type NettoSteuer } from "./beleg-anteile.ts";
import { allocateSplitTax } from "./document-split.ts";
import { PRIVATENTNAHME, type ExpenseCategory } from "./kontenplan.ts";
import type { BasisPoints, Cents } from "./money.ts";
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

type Steuerzeile = { net: Cents; platz: number; parentId?: number | null | undefined };

/** Für Gleichstände gilt die Formularreihenfolge: jede Entnahme direkt hinter ihrer Ausgangsposition. */
const formularplatz = (z: Steuerzeile) => (z.parentId == null ? 2 * z.platz : 2 * z.parentId + 1);

/** Steuer in Belegwährung je gespeicherter Zeile. Der Rest nach dem Abschneiden geht an den größten Nettobetrag. */
export function verteileSteuerLautBeleg(summe: Cents, zeilen: readonly Steuerzeile[]): Cents[] | null {
  const basis = zeilen.reduce((summe, z) => summe + z.net, 0);
  if (basis === 0) return null;
  const roh = zeilen.map((z) => Math.trunc((summe * z.net) / basis));
  const groesste = zeilen.reduce((best, z, i) => {
    const bisher = zeilen[best]!;
    if (Math.abs(z.net) === Math.abs(bisher.net)) return formularplatz(z) < formularplatz(bisher) ? i : best;
    return Math.abs(z.net) > Math.abs(bisher.net) ? i : best;
  }, 0);
  roh[groesste]! += summe - roh.reduce((a, b) => a + b, 0);
  return roh;
}

/** Eine abgespaltene Entnahme behält ihre eigene Steuer, die übrigen Positionen teilen sich den Rest (#1976). */
export function mitSatzsteuer<P extends Position>(positionen: readonly P[], saetze: readonly Satz[]): (Omit<P, "tax"> & { tax: Cents })[] {
  const verteilt = allocateSplitTax(
    positionen.map((p) => ({ category: p.category as ExpenseCategory, taxRate: p.taxRate, net: p.net, ...(p.tax != null ? { tax: p.tax } : {}) })),
    [...saetze],
  );
  return positionen.map((p, i) => ({ ...p, tax: verteilt[i]!.tax }));
}

function privatanteilInEuro(position: Position, original: NettoSteuer, privateSteuer: Cents, euro: NettoSteuer): NettoSteuer {
  const net = position.originalNet ?? position.net;
  if (position.allocation) return bruttoAnteile(euro, flaechenSatz(position.allocation).privat).private;
  if (!original.net || net === original.net) return net === 0 ? { net: 0, tax: 0 } : euro;
  const prozent = privatanteilInProzent(original, { net, tax: privateSteuer }, true);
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
    const belegsteuer = verteileSteuerLautBeleg(
      satz.originalTax ?? 0,
      indices.map((i) => ({ net: lautBeleg(i), platz: i + 1, parentId: positionen[i]!.parentId })),
    );
    const steuerDerZeile = new Map(indices.map((i, k) => [i, belegsteuer?.[k] ?? 0]));
    for (const [k, i] of gruppen.entries()) {
      ergebnis[i]!.net = netto[k]!;
      const kind = kinder.get(i);
      if (kind === undefined) continue;
      const privateSteuer = steuerDerZeile.get(kind)!;
      const original = { net: gewichte[k]!, tax: steuerDerZeile.get(i)! + privateSteuer };
      const privat = privatanteilInEuro(positionen[kind]!, original, privateSteuer, { net: netto[k]!, tax: steuer[k]! });
      ergebnis[i]!.net -= privat.net;
      Object.assign(ergebnis[kind]!, privat);
    }
  }
  return mitSatzsteuer(ergebnis, saetze);
}
