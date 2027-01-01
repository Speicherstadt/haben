import { legacyReferencedInvoiceId } from "@haben/core";
import { and, eq } from "drizzle-orm";
import { gueltigeFassung } from "../auswertungen/index.ts";
import { schema, type Db, type Tx } from "../../db/index.ts";

type LegacyVoucher = typeof schema.lexofficeVouchers.$inferSelect;

/** Archivierte Rechnung, auf die sich eine Gutschrift bezieht, und, falls in Haben übernommen, die Rechnung dort */
export async function referencedInvoice(
  q: Db | Tx,
  voucher: Pick<LegacyVoucher, "source" | "raw">,
): Promise<{ voucherId: string; number: string; invoiceId: string | null } | null> {
  const lexofficeId = legacyReferencedInvoiceId(voucher.source, voucher.raw);
  if (!lexofficeId) return null;
  const [archived] = await q
    .select({ id: schema.lexofficeVouchers.id, number: schema.lexofficeVouchers.number })
    .from(schema.lexofficeVouchers)
    .where(
      and(eq(schema.lexofficeVouchers.source, voucher.source), eq(schema.lexofficeVouchers.lexofficeId, lexofficeId), gueltigeFassung("lexoffice_vouchers")),
    );
  if (!archived) return null;
  const [taken] = await q
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.lexofficeVoucherId, archived.id), eq(schema.invoices.kind, "rechnung")));
  return { voucherId: archived.id, number: archived.number, invoiceId: taken?.id ?? null };
}
