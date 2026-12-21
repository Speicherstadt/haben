import { and, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/**
 * Die festgeschriebene Rechnung aus derselben Datei (#2584) und ob sie storniert ist (#3543). Gibt es mehrere, etwa nach
 * Storno und neuer Übernahme, geht eine geltende vor.
 */
export async function rechnungZurDatei(sha256: string, q: Db | Tx = db): Promise<{ id: string; storniert: boolean } | null> {
  const storno = alias(schema.invoices, "storno");
  const storniert = sql<boolean>`${storno.id} is not null`;
  const [rechnung] = await q
    .select({ id: schema.invoices.id, storniert })
    .from(schema.invoices)
    .leftJoin(storno, and(eq(storno.correctsId, schema.invoices.id), eq(storno.kind, "storno"), eq(storno.status, "final")))
    .where(and(eq(schema.invoices.pdfSha256, sha256), eq(schema.invoices.status, "final")))
    .orderBy(storniert)
    .limit(1);
  return rechnung ?? null;
}
