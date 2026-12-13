import { betraegeAusPositionen, steuerDerBelegpositionen, positionenInEuro, type BasisPoints, type Cents, PRIVATENTNAHME } from "@haben/core";
import { UserError } from "../../errors.ts";
import { ohnePlatz, positionenAusBeleg, type Belegposition, type NeuePosition } from "./positionen.ts";
import type { PositionInput } from "./splits.ts";

/*
 * Eingabe eines Belegs in Positionen (#1975, docs/adr/belege-positionen.md). Gespeichert werden nur Positionen:
 *
 * - `positions`: Positionen mit Netto in Belegwährung. Die Beträge je Satz folgen daraus (betraegeAusPositionen); die
 *   Steuer je Satz bleibt laut Rechnung korrigierbar (§ 14 Abs. 4 Nr. 8 UStG) und steht dann in `amounts`.
 * - ohne `positions` die Beträge je Satz, wie eingegeben, mit einer Position je Satz ohne Kategorie, etwa im Entwurf.
 *
 * Kategorie, eigenes Konto und Privatanteil am ganzen Beleg nimmt die Eingabe nicht an. Am Beleg stehen sie nur noch bei
 * festgeschriebenem Altbestand, den positionen.ts liest.
 */

type Satzzeile = {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  vorsteuerAnteil: BasisPoints | null;
  originalNet: Cents | null;
  originalTax: Cents | null;
};

/** Die Eingabe, soweit sie die Kontierung betrifft */
export interface Kontierungseingabe {
  currency: string;
  amounts: Satzzeile[];
  positions: PositionInput[];
}

const fremd = (eingabe: { currency: string }) => eingabe.currency !== "EUR";

/**
 * Beträge je Satz der Eingabe: mit `positions` aus ihnen summiert, die Steuer je Satz aus `amounts`, wenn sie dort für den
 * Satz steht, sonst kaufmännisch aus dem Netto; Vorsteueranteil je Satz aus `amounts`. Bei Fremdwährung gilt das für die
 * Beträge laut Beleg, Euro rechnet euroAmounts mit dem Kurs. Ohne `positions` die Beträge wie eingegeben.
 */
export function betraegeDerEingabe(eingabe: Kontierungseingabe): Satzzeile[] {
  if (eingabe.positions.length === 0) return eingabe.amounts;
  const korrektur = (rate: BasisPoints) => eingabe.amounts.find((a) => a.taxRate === rate);
  const steuer = eingabe.amounts.flatMap((a) => {
    const tax = fremd(eingabe) ? a.originalTax : a.tax;
    return tax === null ? [] : [{ taxRate: a.taxRate, tax }];
  });
  return betraegeAusPositionen(eingabe.positions, steuer).map(({ taxRate, net, tax }) => {
    const vorsteuerAnteil = korrektur(taxRate)?.vorsteuerAnteil ?? null;
    return fremd(eingabe)
      ? { taxRate, net: 0, tax: 0, vorsteuerAnteil, originalNet: net, originalTax: tax }
      : { taxRate, net, tax, vorsteuerAnteil, originalNet: null, originalTax: null };
  });
}

/** Eine mitgeschickte Steuer in Euro ist nur an der Privatentnahme erlaubt. */
function mitSteuer(
  positionen: readonly (Omit<NeuePosition, "tax"> & { tax?: Cents | null; rundungscent?: number })[],
  euro: readonly Satzzeile[],
): NeuePosition[] {
  if (positionen.some((p) => p.tax != null && p.category !== PRIVATENTNAHME)) {
    throw new UserError("Eine eigene Steuer gibt es nur an einer Privatentnahme; die Steuer der übrigen Positionen verteilt Haben.");
  }
  const steuern = steuerDerBelegpositionen(positionen, euro);
  return positionen.map(({ rundungscent: _rundungscent, ...p }, i) => ({ ...p, tax: steuern[i]! }));
}

/** Positionen der Eingabe mit den Euro-Beträgen je Satz (euroAmounts) */
export function positionenDerEingabe(eingabe: Kontierungseingabe, euro: readonly Satzzeile[]): NeuePosition[] {
  if (eingabe.positions.length === 0) {
    return ohnePlatz(positionenAusBeleg({ category: null, ownAccountId: null, privateShare: 0, fremd: fremd(eingabe) }, euro));
  }
  if (fremd(eingabe))
    return positionenInEuro(
      eingabe.positions.map(({ rundungscent: _rundungscent, ...p }) => ({ ...p, originalNet: p.net })),
      euro,
    );
  return mitSteuer(
    eingabe.positions.map((p) => ({ ...p, originalNet: null })),
    euro,
  );
}

/** Offene Belege mit späterem Kurs verwenden dieselbe Aufteilung wie beim Speichern mit bekanntem Kurs. */
export function positionenZumKurs(positionen: readonly Belegposition[], euro: readonly Satzzeile[]): NeuePosition[] {
  return positionenInEuro(ohnePlatz(positionen), euro);
}
