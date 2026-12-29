import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { eRechnungAnhang, eRechnungDarstellung, type ERechnungDarstellung } from "../../e-rechnung-darstellung.ts";
import { loadFile } from "../../storage.ts";

export type BelegERechnung = ERechnungDarstellung;

async function datei(id: string) {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, mimeType: schema.documents.mimeType, filename: schema.documents.filename })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return doc ? { bytes: await loadFile(doc.sha256), mimeType: doc.mimeType, filename: doc.filename } : null;
}

/** Die E-Rechnung eines Belegs zum Anzeigen (#3902); null, wenn es den Beleg nicht gibt */
export async function belegERechnung(id: string): Promise<BelegERechnung | null> {
  const beleg = await datei(id);
  return beleg && eRechnungDarstellung(beleg);
}

/** Die `nr`-te Datei, die in der E-Rechnung eines Belegs steckt (BG-24); null, wenn es sie nicht gibt */
export async function belegAnhang(id: string, nr: number) {
  const beleg = await datei(id);
  return beleg && eRechnungAnhang(beleg, nr);
}
