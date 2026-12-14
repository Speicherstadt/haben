import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import type { WebhookEreignis } from "./arten.ts";
import { anstossen } from "./zustellen.ts";

/*
 * Ereignisse der Webhooks (#3186). Eine Aktion meldet ihr Ereignis mit `melden` in ihrer eigenen Transaktion: Für jeden
 * aktiven Webhook, der die Art abonniert hat, entsteht eine Zustellung (Outbox). Rollt die Aktion zurück, verschwindet
 * auch die Zustellung; gesendet wird erst nach dem Commit (zustellen.ts).
 */

/** Merkt das Ereignis für alle aktiven Webhooks vor, die es abonniert haben; ohne Abonnenten schreibt es nichts. Gibt die Zahl der Zustellungen zurück */
export async function melden(tx: Tx, type: WebhookEreignis, objectId: string): Promise<number> {
  const w = schema.webhooks;
  const t = schema.mcpTokens;
  // Webhooks gelten nur bei eingeschaltetem Zugang für die API, unter dem der Empfänger das Objekt liest; ein über die
  // API angelegter nur, solange sein Token gilt
  const [zugang] = await tx.select({ an: schema.company.mcpEnabled }).from(schema.company).where(eq(schema.company.id, 1));
  if (!zugang?.an) return 0;
  const ziele = await tx
    .select({ id: w.id })
    .from(w)
    .leftJoin(t, eq(t.id, w.tokenId))
    .where(and(eq(w.enabled, true), sql`${type} = any(${w.events})`, or(isNull(w.tokenId), and(isNull(t.revokedAt), gt(t.expiresAt, sql`now()`)))))
    // Ein gleichzeitig gelöschter Webhook fällt heraus, statt die Aktion am Fremdschlüssel scheitern zu lassen
    .for("key share", { of: w });
  if (ziele.length === 0) return 0;
  const eventId = randomUUID();
  const occurredAt = new Date();
  await tx.insert(schema.webhookDeliveries).values(ziele.map((ziel) => ({ webhookId: ziel.id, eventId, type, objectId, occurredAt })));
  // Nach dem Commit der Aktion zustellen; endet die Transaktion später, holt der Takt des Zustellers die Zeilen
  anstossen();
  return ziele.length;
}
