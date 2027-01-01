import { eRechnungAnhang, eRechnungDarstellung, type ERechnungDarstellung } from "@haben/dokumente";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";

/*
 * Die E-Rechnung einer Rechnung, die aus einem Fremdsystem übernommen wurde (#3902): Dort führt das XML des Originals. Was
 * Haben selbst geschrieben hat, zeigt weiter sein PDF.
 */
async function datei(id: string) {
  const [invoice] = await db
    .select({ xml: schema.invoices.xml, xmlFileSha256: schema.invoices.xmlFileSha256 })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.id, id), eq(schema.invoices.externalSource, schema.FREMDSYSTEM)));
  // Ist die XML-Datei das Original (#4203), liest die Darstellung ihre Bytes, mit deren Angabe zur Kodierung
  if (invoice?.xmlFileSha256) return { bytes: await loadFile(invoice.xmlFileSha256), mimeType: "application/xml", filename: "rechnung.xml" };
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
