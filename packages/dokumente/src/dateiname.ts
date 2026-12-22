import { invoiceKindTitle, texts, type Language } from "./i18n.ts";
import type { InvoiceFormat, InvoiceKind, InvoiceVariant, Seller } from "./types.ts";

/**
 * Zeichen, die Windows, macOS oder Linux in Dateinamen nicht erlauben, und Leerraum werden zu einem „-“, etwa
 * „RE/2026/1“ zu „RE-2026-1“. Gilt für alle Dateinamen aus Nummern und Belegarten.
 */
export const fileSafe = (value: string) => value.replace(/[\\/:*?"<>|\s]+/g, "-");

/**
 * Dateiname eines Belegs, der das Haus verlässt, mit dem Betrieb hinten (#2535): „Angebot-AN-2026-1-Muster-GmbH.pdf“.
 * `company` ist der Name, wie er auf dem Beleg steht, mit Rechtsform und Umlauten; ohne ihn endet der Name mit `stem`.
 */
export function companyFilename(stem: string, company: string | null | undefined, extension: "pdf" | "xml"): string {
  const suffix = fileSafe(company?.trim() ?? "");
  return `${fileSafe(stem)}${suffix ? `-${suffix}` : ""}.${extension}`;
}

/** Was den Dateinamen einer festgeschriebenen Rechnung bestimmt */
export interface InvoiceFileFacts {
  kind: InvoiceKind;
  variant?: InvoiceVariant | null;
  number: string;
  language: Language;
  format: InvoiceFormat;
  /** Verkäufer, wie er auf der Rechnung steht; null, wo keiner gespeichert ist oder der Betrieb nicht in den Namen soll */
  seller: Pick<Seller, "name"> | null;
}

/**
 * Dateiname von PDF bzw. XML einer festgeschriebenen Rechnung (#2400): Belegart in der Sprache der Rechnung wie beim
 * Entwurf, die Nummer und der Betrieb, etwa „Rechnung-RE-2026-001-Muster-GmbH.pdf“, „Invoice-RE-2026-1-ubl-Muster-GmbH.xml“
 */
export function invoiceFilename(invoice: InvoiceFileFacts, file: "pdf" | "xml"): string {
  const stem = `${invoiceKindTitle(texts(invoice.language), invoice)}-${invoice.number}`;
  const syntax = invoice.format === "xrechnung-ubl" ? "ubl" : "cii";
  return companyFilename(file === "xml" ? `${stem}-${syntax}` : stem, invoice.seller?.name, file);
}
