import { and, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { Fenster } from "./adapter.ts";
import { minusDays, utcDay } from "./regeln.ts";

/*
 * Bis zu welchem Tag eine Verbindung vollständig abgerufen ist (#4137), `covered_to`. Den Abrufstand einer Lieferung hält
 * `import_batches` fest; ein Abruf ohne neue Umsätze legt aber keine an, und `last_sync_at` setzt der Zeitplan auch nach einem Fehler.
 */

type Row = typeof schema.pspConnections.$inferSelect;

/**
 * Stand vor diesem Abruf. Ohne `covered_to` (Verbindung von vor der Spalte oder neu angelegt) gilt der Stand der Lieferungen, und
 * davor endet er, wo eine etwas offen ließ, das keine spätere nachholte. Leere Abrufe danach zeigt nur `fetch_from`, denn nur ein
 * gelungener Abruf rückt es vor. Das zählt, wenn schon der gewählte erste Tag an die Lieferungen anschloss; sonst liegt dort eine
 * Lücke, die ein früher gewählter erster Tag schließt.
 */
export async function standVorAbruf(row: Row): Promise<string> {
  if (row.coveredTo) return row.coveredTo;
  const b = schema.importBatches;
  const lieferungen = (
    await db
      .select({ checkpoint: b.checkpoint, blocking: b.blocking, openFrom: b.openFrom, von: b.coverageFrom, bis: b.coverageTo })
      .from(b)
      .innerJoin(schema.importSources, eq(schema.importSources.id, b.sourceId))
      .where(and(eq(schema.importSources.provider, row.provider), eq(schema.importSources.externalAccountId, row.accountId)))
  ).map((l) => ({ ...l, offenAb: l.blocking > 0 ? (l.openFrom ?? l.von) : null }));
  const offen = lieferungen.flatMap(({ offenAb, bis }) => {
    const nachgeholt = offenAb && lieferungen.some((n) => n.von <= offenAb && n.bis >= bis && (!n.offenAb || n.offenAb > offenAb));
    return offenAb && !nachgeholt ? minusDays(offenAb, 1) : [];
  });
  if (offen.length > 0) return offen.sort()[0]!;
  const checkpoint = lieferungen
    .flatMap((l) => l.checkpoint ?? [])
    .sort()
    .at(-1);
  const bisStart = minusDays(row.fetchFrom, 1);
  if (!checkpoint) return bisStart;
  return minusDays(row.abrufStart, 1) <= checkpoint && bisStart > checkpoint ? bisStart : checkpoint;
}

/** Ein Abruf ohne neue Umsätze schließt sein Fenster ab, wenn es an den Stand anschließt; sonst liegt davor noch etwas offen */
export const leerAbgerufenBis = (stand: string, { dateFrom, dateTo }: Fenster): string => (minusDays(dateFrom, 1) <= stand ? dateTo : stand);

/** So lange kann PayPal eine Transaktion verspätet zeigen (Transaction Search: „a maximum of three hours“) */
const VERZUG = 3 * 60 * 60 * 1000;

/**
 * Neuer Stand nach einem gelungenen Abruf bis `bis`, nie vor dem bisherigen. Der Tag des Abrufs zählt nicht, er ist noch nicht
 * vorbei, und der Vortag erst nach dem Verzug.
 */
export function nachAbruf(stand: string, bis: string | undefined, now: Date): string {
  const gestern = minusDays(utcDay(new Date(now.getTime() - VERZUG)), 1);
  const neu = bis && bis < gestern ? bis : gestern;
  return bis && neu > stand ? neu : stand;
}
