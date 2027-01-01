import type { LegacyPayment, LegacySource } from "../../db/schema.ts";

type Row = {
  source: LegacySource;
  lexofficeId: string;
  type: string;
  status: string;
  gross: number;
  payment: LegacyPayment | null;
  relatedVouchers: unknown[] | null;
};

/** Mit Gutschriften verrechnet, in Cent */
const offsetAmount = (row: Row) => (row.payment?.items ?? []).filter((i) => i.type === "partPaymentCreditNote").reduce((sum, i) => sum + Math.abs(i.amount), 0);

/**
 * Kennungen der Belege aus Lexware Office, die auch bei Soll nach den Zahlungen zählen (#4638): Abschlagsrechnungen, denn vor der
 * Leistung entsteht die Steuer erst mit dem Geld (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG), und Gutschriften, mit denen eine davon
 * genau verrechnet ist: Was nie gezählt hat, mindern sie nicht.
 *
 * Doppelt zählt dabei nichts: Lexware Office zieht in der Schlussrechnung nur vollständig bezahlte Abschläge ab
 * (https://help.lexware.de/de-form/articles/661465), und Haben übernimmt sie mit dem Rest (mapSalesDocument, webSalesDocument).
 *
 * Was sich nicht klären lässt, zählt weiter nach Belegdatum, sonst fehlte ein Umsatz oder eine Gutschrift minderte zu viel:
 * - bezahlt, aber ohne Zahlungen; ob die API sie immer liefert, ist nicht dokumentiert (https://developers.lexware.io/docs/,
 *   Payments Endpoint)
 * - verrechnet, aber ohne Gutschrift in dieser Höhe, die sich darauf bezieht. Die Sicherung nennt den Bezug nicht, und welche Art
 *   `relatedVouchers` bei einem Abschlag trägt, ist nicht dokumentiert; deshalb gilt die Kennung.
 */
export function advanceVouchers(rows: readonly Row[]): Set<string> {
  const lexware = rows.filter((r) => r.source === "lexoffice");
  const creditFor = (advance: Row) =>
    lexware.find(
      (r) => Math.abs(r.gross) === offsetAmount(advance) && r.relatedVouchers?.some((v) => (v as { id?: unknown } | null)?.id === advance.lexofficeId),
    );
  return new Set(
    lexware
      .filter((r) => r.type === "downpaymentinvoice" && (r.status !== "paid" || r.payment?.items.length))
      .flatMap((r) => {
        if (offsetAmount(r) === 0) return [r.lexofficeId];
        const credit = creditFor(r);
        return credit ? [r.lexofficeId, credit.lexofficeId] : [];
      }),
  );
}
