// Fragen an einen Umsatz, bevor die Automatik ihn bucht (auto-zuordnung.ts, auto-ruecklastschrift.ts, auto-geldtransit.ts, auto-gebuehren.ts)

import { inArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/**
 * Die IDs als ein Array-Parameter statt als Liste: Alle offenen Eingänge können mehr sein, als der Treiber Parameter je
 * Abfrage nimmt (65 533), wie in rechnungen/zahlungsstand.ts
 */
export const unter = (spalte: AnyPgColumn, ids: readonly string[]): SQL => sql`${spalte} = any(${sql.param([...ids])}::uuid[])`;

/**
 * Ob einer der Umsätze eine Zuordnung hat oder hatte, etwa aus einem gleichzeitigen Lauf (Import und stündlicher Lauf) oder
 * von Hand
 */
export async function zugeordnet(transactionIds: string[], q: Db | Tx = db): Promise<boolean> {
  const { allocations } = schema;
  const [zeile] = await q.select({ id: allocations.id }).from(allocations).where(inArray(allocations.transactionId, transactionIds)).limit(1);
  return zeile !== undefined;
}
