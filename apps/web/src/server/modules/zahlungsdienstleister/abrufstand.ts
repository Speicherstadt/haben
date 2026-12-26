import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { Fenster } from "./adapter.ts";
import { minusDays } from "./regeln.ts";

/*
 * Bis zu welchem Tag eine Verbindung vollständig abgerufen ist (#4137), `covered_to`. Den Abrufstand einer Lieferung hält
 * `import_batches` fest; ein Abruf ohne neue Umsätze legt aber keine an, und `last_sync_at` setzt der Zeitplan auch nach einem Fehler.
 */

type Row = typeof schema.pspConnections.$inferSelect;

/**
 * Stand vor diesem Abruf. Verbindungen von vor `covered_to` haben noch keinen: Dann sind die Abrufe bis zum Start des nächsten
 * durchgelaufen, denn nur ein erfolgreicher rückt ihn vor. Ließ die letzte Lieferung etwas offen, gilt ihr eigener Stand.
 */
export async function standVorAbruf(row: Row): Promise<string> {
  if (row.coveredTo) return row.coveredTo;
  const b = schema.importBatches;
  const [letzte] = await db
    .select({ checkpoint: b.checkpoint, blocking: b.blocking, coverageFrom: b.coverageFrom })
    .from(b)
    .innerJoin(schema.importSources, eq(schema.importSources.id, b.sourceId))
    .where(and(eq(schema.importSources.provider, row.provider), eq(schema.importSources.externalAccountId, row.accountId)))
    .orderBy(desc(b.createdAt))
    .limit(1);
  if (letzte && letzte.blocking > 0) return letzte.checkpoint ?? minusDays(letzte.coverageFrom, 1);
  return minusDays(row.fetchFrom, 1);
}

/** Ein Abruf ohne neue Umsätze schließt sein Fenster ab, wenn es an den Stand anschließt; sonst liegt davor noch etwas offen */
export const leerAbgerufenBis = (stand: string, { dateFrom, dateTo }: Fenster): string | undefined => (minusDays(dateFrom, 1) <= stand ? dateTo : undefined);

/**
 * Neuer Stand nach einem gelungenen Abruf bis `bis` (undefined: rückt nicht vor), nie vor dem bisherigen. Der Tag des Abrufs zählt
 * nicht: Er ist noch nicht vorbei, und PayPal zeigt Transaktionen bis zu drei Stunden später (Transaction Search).
 */
export function nachAbruf(bisher: string | null, { dateTo }: Fenster, bis: string | undefined): string | null {
  const gestern = minusDays(dateTo, 1);
  const neu = bis && bis > gestern ? gestern : bis;
  return neu && (!bisher || neu > bisher) ? neu : bisher;
}
