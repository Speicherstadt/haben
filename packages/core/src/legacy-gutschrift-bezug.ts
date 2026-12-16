/*
 * Rechnung, auf die sich eine Gutschrift an einen Kunden aus dem Altprogramm bezieht (#472), aus der gespeicherten Antwort:
 * - sevDesk: `refSrcInvoice` (laut OpenAPI Pflicht bei UNDERACHIEVEMENT), sonst `origin` mit objectName „Invoice“
 * - Lexoffice: `relatedVouchers` mit voucherType „invoice“ (Gutschrift aus dem Rechnungsmodul)
 * - MOCO: `reversed_invoice_id` an der Stornorechnung
 * Manuell angelegte Gutschriften haben keinen Bezug.
 */

type Ref = { id?: unknown; objectName?: unknown } | null | undefined;

/** Kennung der Rechnung im Archiv (`lexoffice_id` derselben Quelle), null ohne Bezug */
export function legacyReferencedInvoiceId(source: string, raw: unknown): string | null {
  const r = (raw ?? {}) as { refSrcInvoice?: Ref; origin?: Ref; relatedVouchers?: { id?: unknown; voucherType?: unknown }[] | null };
  if (source === "sevdesk") {
    const ref = r.refSrcInvoice?.id ? r.refSrcInvoice : r.origin?.objectName === "Invoice" ? r.origin : null;
    return ref?.id ? `invoice/${String(ref.id)}` : null;
  }
  // MOCO: Storno mit reversed_invoice_id (https://everii-group.github.io/mocoapp-api-docs/sections/invoices.html)
  if (source === "moco") {
    const reversed = (raw as { reversed_invoice_id?: unknown } | null)?.reversed_invoice_id;
    return reversed == null || reversed === "" ? null : `moco/invoice/${String(reversed)}`;
  }
  if (source === "lexoffice") {
    const related = (r.relatedVouchers ?? []).find((v) => v.voucherType === "invoice" && typeof v.id === "string");
    return related ? String(related.id) : null;
  }
  return null;
}
