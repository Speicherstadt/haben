import { and, eq, inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";

/**
 * Die Einfuhrumsatzsteuer je Beleg aus den Positionen der Kategorie „Einfuhrumsatzsteuer“ (#3648): der Betrag des
 * Bescheids, Netto und Steuer zusammen, für Kz 62. Ein Beleg ohne solche Position fehlt in der Liste. Gilt nur für Belege
 * mit mehreren Kontierungen; trägt der ganze Beleg die Kategorie, rechnet vorsteuer-belege.ts sie aus seinen Beträgen.
 */
export async function einfuhrZeilen(ids: readonly string[], q: Db | Tx): Promise<Map<string, number>> {
  const eindeutig = [...new Set(ids)];
  const result = new Map<string, number>();
  if (eindeutig.length === 0) return result;
  const rows = await q
    .select({ documentId: schema.documentSplits.documentId, net: schema.documentSplits.net, tax: schema.documentSplits.tax })
    .from(schema.documentSplits)
    .where(and(inArray(schema.documentSplits.documentId, eindeutig), eq(schema.documentSplits.category, "einfuhrumsatzsteuer")));
  for (const row of rows) result.set(row.documentId, (result.get(row.documentId) ?? 0) + row.net + row.tax);
  return result;
}
