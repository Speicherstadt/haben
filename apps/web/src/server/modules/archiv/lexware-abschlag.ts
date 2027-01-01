import type { LegacyPayment, LegacySource } from "../../db/schema.ts";

type Row = {
  source: LegacySource;
  lexofficeId: string;
  type: string;
  status: string;
  payment: LegacyPayment | null;
  relatedVouchers: unknown[] | null;
};

const isOffset = (row: Row) => row.payment?.items.some((i) => i.type === "partPaymentCreditNote") ?? false;

/**
 * Kennungen der Belege aus Lexware Office, die auch bei Soll nach den Zahlungen zählen (#4638): Abschlagsrechnungen, denn vor der
 * Leistung entsteht die Steuer erst mit dem Geld (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG), und Gutschriften, mit denen eine davon
 * verrechnet ist: Was nie gezählt hat, mindern sie nicht.
 *
 * Doppelt zählt dabei nichts: Lexware Office zieht in der Schlussrechnung nur vollständig bezahlte Abschläge ab
 * (https://help.lexware.de/de-form/articles/661465), und Haben übernimmt sie mit dem Rest (mapSalesDocument, webSalesDocument).
 *
 * Ein bezahlter Abschlag ohne Zahlungen zählt weiter nach Belegdatum, sonst fehlte er: Ob die API sie immer liefert, ist nicht
 * dokumentiert (https://developers.lexware.io/docs/, Payments Endpoint). Ebenso wenig, welche Art `relatedVouchers` bei einem
 * Abschlag nennt; deshalb gilt die Kennung.
 */
export function advanceVouchers(rows: readonly Row[]): Set<string> {
  const lexware = rows.filter((r) => r.source === "lexoffice");
  const advances = lexware.filter((r) => r.type === "downpaymentinvoice" && (r.status !== "paid" || r.payment?.items.length));
  const offset = new Set<unknown>(advances.filter(isOffset).map((r) => r.lexofficeId));
  const credits = lexware.filter((r) => r.relatedVouchers?.some((v) => offset.has((v as { id?: unknown } | null)?.id)));
  return new Set([...advances, ...credits].map((r) => r.lexofficeId));
}
