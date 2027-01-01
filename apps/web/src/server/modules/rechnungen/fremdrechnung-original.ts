import { eq } from "drizzle-orm";
import { eRechnungDarstellung, readEInvoice } from "@haben/dokumente";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { sniff } from "../../storage.ts";
import { InvoiceError } from "./invoice-error.ts";
import { looksLikePdf } from "./fremdsystem.ts";
import type { Invoice } from "./invoices.ts";

/*
 * Das Original einer übernommenen Rechnung ist ihr PDF oder, bei einer reinen E-Rechnung, die XML-Datei selbst (#4203):
 * Aufbewahrt wird die Rechnung in der Form, in der sie ausgestellt wurde (§ 14b UStG, GoBD Rn. 130 ff.).
 */

export function assertOriginal(bytes: Uint8Array): void {
  if (!looksLikePdf(bytes) && sniff(bytes)?.kind !== "xml") throw new InvoiceError("Das Original muss ein PDF oder eine E-Rechnung als XML sein.");
}

/** Der Satz für die Notiz an der Rechnung */
export const originalSatz = (bytes: Uint8Array) => `${looksLikePdf(bytes) ? "das PDF" : "die XML-Datei"} ist das Original.`;

/**
 * Format der XML-Datei, die das Original ist. MINIMUM und BASIC-WL sind keine E-Rechnung (BMF 15.10.2024, Rn. 30) und
 * ohne PDF keine Rechnung, die man aufbewahren könnte.
 */
export async function xmlOriginalFormat(bytes: Uint8Array, xml: string | null): Promise<"xrechnung-cii" | "xrechnung-ubl"> {
  const darstellung = xml ? await eRechnungDarstellung({ bytes, mimeType: "application/xml", filename: "rechnung.xml" }).catch(() => null) : null;
  if (darstellung?.art !== "ansicht" || darstellung.ansicht.keineERechnung)
    throw new InvoiceError("Die XML-Datei ist keine E-Rechnung, die Haben übernehmen kann.");
  return /<([\w.-]+:)?CrossIndustryInvoice[\s>]/.test(xml!) ? "xrechnung-cii" : "xrechnung-ubl";
}

/** Was gegen die Datei als wartende Ausgangsrechnung spricht, oder null: PDF, sonst eine lesbare E-Rechnung als XML */
export async function ausgangsDateiProblem(file: { bytes: Uint8Array; filename: string }): Promise<string | null> {
  const art = sniff(file.bytes)?.kind;
  if (art === "pdf") return null;
  if (art !== "xml") return "Ausgangsrechnungen übernimmt Haben nur als PDF oder E-Rechnung (XML).";
  const read = await readEInvoice({ ...file, mimeType: "application/xml" }).catch(() => null);
  return xmlOriginalFormat(file.bytes, read?.xml ?? null).then(
    () => null,
    (error: InvoiceError) => error.message,
  );
}

/**
 * Format für Storno, Korrektur und Kopie. Eine übernommene reine E-Rechnung (#4203) trägt das Format des fremden
 * Programms; was Haben selbst ausstellt, folgt den Vorgaben des Kunden wie ein neuer Entwurf.
 */
export async function nachfolgeFormat(tx: Db | Tx, invoice: Pick<Invoice, "contactId" | "format" | "xmlFileSha256">): Promise<Invoice["format"]> {
  if (!invoice.xmlFileSha256) return invoice.format;
  const [kunde] = await tx
    .select({ defaultFormat: schema.contacts.defaultFormat, leitwegId: schema.contacts.leitwegId })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, invoice.contactId!));
  const [firma] = await tx.select({ defaultFormat: schema.company.defaultFormat }).from(schema.company);
  return kunde?.defaultFormat ?? (kunde?.leitwegId ? "xrechnung-cii" : firma!.defaultFormat);
}
