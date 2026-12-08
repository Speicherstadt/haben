import { istPrivatentnahme } from "@haben/core";
import { type Basis, type PositionState, positionenFuerSpeichern } from "./-beleg-positionen.ts";

/**
 * GbR (#2540): ob der Dialog „Beleg buchen?“ nach dem Gesellschafter fragt, weil die Buchung ein Privatkonto berührt:
 * privat bezahlt, ein Privatanteil am Beleg (Altbestand) oder eine Entnahme unter den Positionen. Gezählt werden die
 * Positionen, wie sie gespeichert werden (positionenFuerSpeichern): Eine Unterzeile „davon privat“ an einer leeren
 * Position, ohne Prozentsatz oder mit gerundet 0 Cent ergibt keine Entnahme. Der Server lehnt eine Wahl ohne Privatzeile
 * ab (gbrPartnerForPosting); fragte der Dialog dort trotzdem, ließe sich der Beleg nicht buchen.
 */
export function belegVerlangtGesellschafter(beleg: {
  gbr: boolean;
  payment: string;
  privatanteilAmBeleg: boolean;
  positionen: readonly PositionState[];
  basis: Basis;
}): boolean {
  if (!beleg.gbr) return false;
  if (beleg.payment === "privat" || beleg.privatanteilAmBeleg) return true;
  return positionenFuerSpeichern(beleg.positionen, beleg.basis).some((p) => p.category !== null && istPrivatentnahme(p.category));
}
