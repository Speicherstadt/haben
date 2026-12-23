import { istAnteil, type PositionState } from "./-beleg-positionen.ts";

/*
 * Kostenstelle vom Hochladen über die REST-API (#3501): Solange der Beleg keine Beträge hat, steht sie an einer leeren
 * Position. Im Formular ist das eine Zeile ohne Betrag wie die an jedem leeren Beleg; sie zählt nicht, und eine neue
 * Position übernimmt ihre Kostenstelle (neuePosition).
 */

/** Trägt eine gespeicherte Position nur eine Kostenstelle (istVorgabePosition auf dem Server)? Beträge in Belegwährung */
export const nurKostenstelle = (p: {
  category: string | null;
  ownAccountId: string | null;
  kost1Id?: string | null;
  kost2Id?: string | null;
  description: string;
  net: number;
  tax: number;
}): boolean => Boolean(p.kost1Id || p.kost2Id) && p.category === null && !p.ownAccountId && p.description === "" && p.net === 0 && p.tax === 0;

/**
 * Zählt beim Speichern keine Position, geht die Kostenstelle der ersten leeren trotzdem mit, sonst verlöre sie, wer nur den
 * Lieferanten einträgt. Die Kategorie bleibt wie bei jeder leeren Zeile weg.
 */
export function leereMitKostenstelle(positionen: readonly PositionState[]) {
  const leer = positionen.find((p) => !istAnteil(p) && (p.kost1Id || p.kost2Id));
  if (!leer) return [];
  const { taxRate, kost1Id, kost2Id } = leer;
  const ohne = { category: null, ownAccountId: null, net: 0, tax: null, description: "", parentId: null };
  return [{ ...ohne, taxRate, kost1Id: kost1Id || null, kost2Id: kost2Id || null }];
}
