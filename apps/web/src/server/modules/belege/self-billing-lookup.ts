import { eq } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/** Nummer der selbst ausgestellten Gutschrift (#1208), zu der dieser Beleg gehört; null = von einem Lieferanten */
export async function selfBillingNumber(documentId: string, q: Db | Tx = db): Promise<string | null> {
  const [row] = await q.select({ number: schema.selfBillings.number }).from(schema.selfBillings).where(eq(schema.selfBillings.documentId, documentId));
  return row?.number ?? null;
}
