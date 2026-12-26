import { and, isNotNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/**
 * Je Konto bei einem Zahlungsdienstleister der vollständig abgerufene Zeitraum seiner Verbindung (#4137), ab dem gewählten ersten
 * Tag. Ein Abruf ohne neue Umsätze legt dort keinen Import an; bei Bankkonten schon, mit seinem Zeitraum, deshalb fehlen sie hier.
 */
export async function abgerufeneZeitraeume(): Promise<Map<string, { von: string; bis: string }>> {
  const { bankAccountId, abrufStart, coveredTo } = schema.pspConnections;
  const rows = await db
    .select({ bankAccountId, von: abrufStart, bis: coveredTo })
    .from(schema.pspConnections)
    .where(and(isNotNull(bankAccountId), isNotNull(coveredTo)));
  return new Map(rows.map((r) => [r.bankAccountId!, { von: r.von, bis: r.bis! }]));
}
