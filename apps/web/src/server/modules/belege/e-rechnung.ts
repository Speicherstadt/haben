import { type ERechnungAnsicht, eRechnungAnsicht, readEInvoiceDocument, readEInvoiceXml, verschlankt } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";

export type BelegERechnung =
  | { art: "ansicht"; ansicht: ERechnungAnsicht }
  /** keine: Die Datei trägt keine E-Rechnung; unlesbar: ihr XML lässt sich nicht lesen; zu_gross: zu viele Elemente */
  | { art: "keine" | "unlesbar" | "zu_gross" };

/** Mehr Markierungen liest die Ansicht nicht: Millionen Elemente belegten im Leser Gigabytes */
const MAX_MARKIERUNGEN = 500_000;

// split hört nach der Grenze auf, mehr Teile entstehen nicht
const zuViele = (xml: string): boolean => xml.split("<", MAX_MARKIERUNGEN + 2).length > MAX_MARKIERUNGEN + 1;

async function lesen(id: string) {
  const [doc] = await db
    .select({ sha256: schema.documents.sha256, mimeType: schema.documents.mimeType, filename: schema.documents.filename })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  if (!doc) return null;
  const datei = { bytes: await loadFile(doc.sha256), mimeType: doc.mimeType, filename: doc.filename };
  const eingebettet = await readEInvoiceXml(datei).catch(() => "unlesbar" as const);
  if (eingebettet === "unlesbar") return { art: doc.mimeType === "application/pdf" ? ("keine" as const) : eingebettet };
  if (!eingebettet) return { art: "keine" as const };
  if (zuViele(eingebettet.xml)) return { art: "zu_gross" as const };
  try {
    const dokument = readEInvoiceDocument(eingebettet.xml);
    // ZUGFeRD 1.0 hat keine Angaben nach EN 16931, seine Elementnamen läse niemand: Es bleibt beim PDF
    if (dokument.root.name === "CrossIndustryDocument") return { art: "keine" as const };
    return { art: "gelesen" as const, dokument };
  } catch (fehler) {
    // XML, das keine Rechnung ist (etwa ein Kontoauszug), ließ sich lesen und trägt nur keine E-Rechnung
    const fremd = fehler instanceof Error && fehler.message.startsWith("Unknown XML format");
    return { art: fremd ? ("keine" as const) : ("unlesbar" as const) };
  }
}

/** Die E-Rechnung eines Belegs zum Anzeigen, allein aus ihrem XML (#3902); null, wenn es den Beleg nicht gibt */
export async function belegERechnung(id: string): Promise<BelegERechnung | null> {
  const gelesen = await lesen(id);
  if (gelesen?.art !== "gelesen") return gelesen;
  return { art: "ansicht", ansicht: verschlankt(eRechnungAnsicht(gelesen.dokument)) };
}

/** Die `nr`-te Datei, die in der E-Rechnung eines Belegs steckt (BG-24); null, wenn es sie nicht gibt */
export async function belegAnhang(id: string, nr: number): Promise<{ bytes: Uint8Array; filename: string } | null> {
  const gelesen = await lesen(id);
  const anhang = gelesen?.art === "gelesen" ? gelesen.dokument.attachments[nr] : undefined;
  if (!anhang?.content) return null;
  return { bytes: anhang.content, filename: anhang.filename || anhang.id || `anhang-${nr + 1}` };
}
