import { eRechnungAnhang, eRechnungDarstellung, type ERechnungDarstellung } from "@haben/dokumente";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/*
 * Die E-Rechnung einer Rechnung, die aus einem Fremdsystem übernommen wurde (#3902): Dort führt das XML des Originals. Was
 * Haben selbst geschrieben hat, zeigt weiter sein PDF.
 */
async function datei(id: string) {
  const [invoice] = await db
    .select({ xml: schema.invoices.xml })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.id, id), eq(schema.invoices.externalSource, schema.FREMDSYSTEM)));
  return invoice?.xml ? { xml: invoice.xml } : null;
}

export async function rechnungERechnung(id: string): Promise<ERechnungDarstellung> {
  const original = await datei(id);
  return original ? eRechnungDarstellung(original) : { art: "keine" };
}

export async function rechnungERechnungAnhang(id: string, nr: number) {
  const original = await datei(id);
  return original && eRechnungAnhang(original, nr);
}
