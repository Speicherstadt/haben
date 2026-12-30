import type { Cents } from "@haben/core";
import { lexDate, lexToCents } from "./map.ts";
import type { LexOrderDocumentType, LexSalesDocument } from "./types.ts";

/*
 * Angebote, Auftragsbestätigungen und Lieferscheine aus Lexware Office als Auftragsdokumente im Archiv, wie die aus
 * sevDesk und FastBill: ohne Buchungswirkung. Ein Lieferschein trägt keine Summen (developers.lexware.io, Delivery
 * Notes Endpoint: „neither payment conditions nor prices, reductions and tax amounts“).
 */

const KINDS = { quotation: "AN", orderconfirmation: "AB", deliverynote: "LI" } as const;

export interface LexMappedOrder {
  /** Eindeutig über alle Quellen der Tabelle legacy_order_documents */
  externalId: string;
  kind: "AN" | "AB" | "LI";
  number: string;
  date: string;
  status: string;
  contactLexofficeId: string | null;
  contactName: string;
  currency: string;
  net: Cents | null;
  tax: Cents | null;
  gross: Cents | null;
  raw: Record<string, unknown>;
}

export const lexOrderExternalId = (type: LexOrderDocumentType, id: string) => `lexoffice/${type}/${id}`;

const cents = (value: number | null | undefined): Cents | null => (value == null ? null : lexToCents(value));

/** null, wenn das Dokument kein Datum hat; dann lässt es sich keinem Jahr zuordnen */
export function mapOrderDocument(type: LexOrderDocumentType, d: LexSalesDocument, id: string): LexMappedOrder | null {
  const date = lexDate(d.voucherDate);
  if (!date) return null;
  const total = type === "deliverynote" ? null : d.totalPrice;
  return {
    externalId: lexOrderExternalId(type, id),
    kind: KINDS[type],
    number: d.voucherNumber?.trim() ?? "",
    date,
    status: d.voucherStatus?.trim() ?? "",
    contactLexofficeId: d.address?.contactId ?? null,
    contactName: d.address?.name?.trim() ?? "",
    currency: d.totalPrice?.currency?.trim().toUpperCase() || "EUR",
    net: cents(total?.totalNetAmount),
    tax: cents(total?.totalTaxAmount),
    gross: cents(total?.totalGrossAmount),
    raw: d,
  };
}
