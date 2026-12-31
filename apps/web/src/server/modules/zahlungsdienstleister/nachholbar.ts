import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { today } from "../../today.ts";
import { adapterFuer } from "./anbieter.ts";
import { minusDays } from "./regeln.ts";

type Row = typeof schema.pspConnections.$inferSelect;

export interface Zeitraum {
  von: string;
  bis: string;
}

/**
 * Je Verbindung der früheste und der späteste Tag, für den sich Bankgutschriften nachholen lassen (#2504). Es fehlen Verbindungen,
 * bei denen es das nicht gibt: Anbieter ohne Bankgutschriften, ein stillgelegtes Konto, keine Umsätze aus dem Abruf (dann hat die
 * Quelle noch keinen Stichtag) oder ein Fehler beim letzten Abruf.
 *
 * Der letzte Tag ist der vor dem letzten gelungenen Abruf: So weit gilt das Konto ohnehin als abgerufen (`kontoAbdeckung`), ein
 * nachgeholter Umsatz schiebt diesen Stand also nicht vor.
 */
export async function nachholbareZeitraeume(rows: Row[], heute = today()): Promise<Map<string, Zeitraum>> {
  const q = schema.importSources;
  const k = schema.bankAccounts;
  const quellen = await db
    .select({ provider: q.provider, accountId: q.externalAccountId, bankAccountId: q.bankAccountId })
    .from(q)
    .innerJoin(k, eq(k.id, q.bankAccountId))
    .where(and(isNull(k.closedOn), isNull(k.excludedAt)));
  const hatQuelle = (row: Row) => quellen.some((s) => s.provider === row.provider && s.accountId === row.accountId && s.bankAccountId === row.bankAccountId);
  return new Map(
    rows.flatMap((row): [string, Zeitraum][] => {
      const tage = adapterFuer(row.provider)?.bankgutschriften?.rueckblickTage;
      if (!tage || !row.lastSyncAt || row.lastError !== null || !hatQuelle(row)) return [];
      return [[row.id, { von: minusDays(heute, tage), bis: minusDays(today(row.lastSyncAt), 1) }]];
    }),
  );
}
