import { and, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { eRechnungAnhang, eRechnungDarstellung, type ERechnungDarstellung } from "../../e-rechnung-darstellung.ts";

/*
 * Die E-Rechnung einer Rechnung, die aus einem Fremdsystem übernommen wurde (#3902): Dort führt das XML des Originals. Was
 * Haben selbst geschrieben hat, zeigt weiter sein PDF.
 */
async function datei(id: string) {
  const [invoice] = await db
    .select({ xml: schema.invoices.xml })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.id, id), eq(schema.invoices.externalSource, schema.FREMDSYSTEM)));
  return invoice?.xml ? { bytes: new TextEncoder().encode(invoice.xml), mimeType: "application/xml", filename: "rechnung.xml" } : null;
}

export async function rechnungERechnung(id: string): Promise<ERechnungDarstellung> {
  const original = await datei(id);
  return original ? eRechnungDarstellung(original) : { art: "keine" };
}

export async function rechnungERechnungAnhang(id: string, nr: number) {
  const original = await datei(id);
  return original && eRechnungAnhang(original, nr);
}
