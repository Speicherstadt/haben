import { legacyReferencedInvoiceId, type LegacyVatVoucher } from "@haben/core";
import type { LegacyPayment, LegacySource } from "../../db/schema.ts";

type Row = Pick<LegacyVatVoucher, "net" | "tax" | "gross" | "taxes"> & {
  source: LegacySource;
  lexofficeId: string;
  payment: LegacyPayment | null;
  relatedVouchers: unknown[] | null;
};

/**
 * Verrechnung mit einer Gutschrift je Rechnung aus Lexware Office, nach Kennung der Rechnung (#4519). Laut API-Doku (Credit
 * Notes Endpoint) bezieht sich höchstens eine Gutschrift auf eine Rechnung und mindert deren offenen Betrag. Nur wenn die
 * Verrechnung an der Rechnung genau dem Betrag der Gutschrift entspricht; sonst bleibt es bei den Steuersätzen der Rechnung.
 */
export function creditedInvoices(rows: readonly Row[]): Map<string, NonNullable<LegacyVatVoucher["credited"]>> {
  const invoices = new Map(rows.filter((r) => r.source === "lexoffice").map((r) => [r.lexofficeId, r]));
  return new Map(
    rows.flatMap((credit): [string, NonNullable<LegacyVatVoucher["credited"]>][] => {
      const id = credit.relatedVouchers && legacyReferencedInvoiceId(credit.source, credit);
      const offsets = ((id && invoices.get(id)?.payment?.items) || []).filter((i) => i.type === "partPaymentCreditNote");
      const date = offsets
        .map((i) => i.date)
        .sort()
        .at(-1);
      const amount = offsets.reduce((sum, i) => sum + Math.abs(i.amount), 0);
      if (!id || !date || amount === 0 || amount !== Math.abs(credit.gross)) return [];
      return [[id, { date, shares: credit.taxes.map((t) => ({ rate: t.rate, base: -t.net, tax: -t.tax })) }]];
    }),
  );
}
