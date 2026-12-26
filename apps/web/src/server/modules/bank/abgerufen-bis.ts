import { and, isNotNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/**
 * Je Konto bei einem Zahlungsdienstleister der Tag, bis zu dem seine Verbindung vollständig abgerufen ist (#4137). Ein Abruf ohne
 * neue Umsätze legt dort keinen Import an; bei Bankkonten schon, mit seinem Zeitraum, deshalb fehlen sie hier.
 */
export async function abgerufenBis(): Promise<Map<string, string>> {
  const { bankAccountId, coveredTo } = schema.pspConnections;
  const rows = await db
    .select({ bankAccountId, coveredTo })
    .from(schema.pspConnections)
    .where(and(isNotNull(bankAccountId), isNotNull(coveredTo)));
  return new Map(rows.map((r) => [r.bankAccountId!, r.coveredTo!]));
}
