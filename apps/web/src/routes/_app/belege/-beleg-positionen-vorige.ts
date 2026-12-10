import { privatSatz, prozentText, type BasisPoints } from "@haben/core";
import { flaecheAendern } from "./-beleg-flaeche.ts";
import { istAnteil, neuePosition, nextPositionKey, type PositionState } from "./-beleg-positionen.ts";
import { anteilVon, neuerAnteil, privatanteilMoeglich } from "./-beleg-privatanteil.ts";

/**
 * Neue Position wie neuePosition, dazu der Privatanteil der vorigen in Prozent (#2275): Wer Telefon zu 40 % privat erfasst
 * hat, bekommt die nächste Telefonposition wieder mit 40 %. Vorige ist die letzte Position, nicht ihre Entnahme. Ein
 * Privatanteil nach Fläche kommt mit seinen Flächen (#2721).
 */
export function neuePositionenWieVorige(positionen: readonly PositionState[], satz: BasisPoints): PositionState[] {
  const neu = neuePosition(positionen, satz);
  const vorige = positionen.findLast((p) => !istAnteil(p));
  const anteil = vorige ? anteilVon(positionen, vorige.key) : undefined;
  if (!anteil || !privatanteilMoeglich(neu.category)) return [neu];
  if (anteil.flaeche) return [neu, { ...neuerAnteil(neu.key, nextPositionKey(), "", neu.taxRate), ...flaecheAendern(anteil.flaeche) }];
  const prozent = privatSatz(anteil.prozent);
  return prozent === null ? [neu] : [neu, neuerAnteil(neu.key, nextPositionKey(), prozentText(prozent), neu.taxRate)];
}
