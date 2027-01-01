import type { LegacyVatVoucher } from "@haben/core";
import type { LegacyPayment, LegacySource } from "../../db/schema.ts";

export type OffsetRow = Pick<LegacyVatVoucher, "net" | "tax" | "gross" | "taxes"> & {
  source: LegacySource;
  lexofficeId: string;
  payment: LegacyPayment | null;
  relatedVouchers: unknown[] | null;
};

/** Verrechnungen mit Gutschriften an einer Rechnung */
export const creditOffsets = (row: Pick<OffsetRow, "payment">) => (row.payment?.items ?? []).filter((i) => i.type === "partPaymentCreditNote");

/**
 * Rechnungen und Abschlagsrechnungen aus Lexware Office mit der Gutschrift, mit der sie verrechnet sind (#4519). Laut API-Doku
 * (Credit Notes Endpoint) bezieht sich höchstens eine Gutschrift auf eine Rechnung und mindert deren offenen Betrag. Nur wenn die
 * Verrechnung an der Rechnung genau dem Betrag der Gutschrift entspricht. Maßgeblich ist die Kennung: Welche Art `relatedVouchers`
 * bei einem Abschlag nennt, ist nicht dokumentiert (#4638).
 */
export function offsetPairs<T extends OffsetRow>(rows: readonly T[]): { invoice: T; credit: T; date: string }[] {
  const invoices = new Map<unknown, T>(rows.filter((r) => r.source === "lexoffice").map((r) => [r.lexofficeId, r]));
  return rows.flatMap((credit) => {
    if (credit.source !== "lexoffice") return [];
    const invoice = (credit.relatedVouchers ?? []).map((v) => invoices.get((v as { id?: unknown } | null)?.id)).find((r) => r !== undefined);
    const offsets = invoice ? creditOffsets(invoice) : [];
    const date = offsets
      .map((i) => i.date)
      .sort()
      .at(-1);
    const amount = offsets.reduce((sum, i) => sum + Math.abs(i.amount), 0);
    return invoice && date && amount !== 0 && amount === Math.abs(credit.gross) ? [{ invoice, credit, date }] : [];
  });
}

/** Verrechnung je Rechnung, nach Kennung der Rechnung; ohne sie bleibt es bei den Steuersätzen der Rechnung */
export function creditedInvoices(rows: readonly OffsetRow[]): Map<string, NonNullable<LegacyVatVoucher["credited"]>> {
  return new Map(
    offsetPairs(rows).map(({ invoice, credit, date }) => [
      invoice.lexofficeId,
      { date, shares: credit.taxes.map((t) => ({ rate: t.rate, base: -t.net, tax: -t.tax })) },
    ]),
  );
}
