import { type KilometergeldAnbieter, kilometergeldDE } from "./kilometergeld.ts";

/**
 * Was ein Länderpaket an Stelle der deutschen Umsetzung liefern kann (#2359). Ein Fork wie Haben AT ersetzt die
 * länderspezifischen Felder in `apps/web/src/lib/land.ts` über `{ ...LAND_DE, ... }`. Was nicht überschrieben wird,
 * bleibt deutsch.
 */
export interface Land {
  kilometergeld: KilometergeldAnbieter;
}

export const LAND_DE: Land = { kilometergeld: kilometergeldDE };
