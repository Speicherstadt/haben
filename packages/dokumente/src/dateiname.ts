import { invoiceKindTitle, texts, type Language } from "./i18n.ts";
import type { InvoiceFormat, InvoiceKind, InvoiceVariant } from "./types.ts";

/**
 * Zeichen, die Windows, macOS oder Linux in Dateinamen nicht erlauben, und Leerraum werden zu einem „-“, etwa
 * „RE/2026/1“ zu „RE-2026-1“. Gilt für alle Dateinamen aus Nummern und Belegarten.
 */
export const fileSafe = (value: string) => value.replace(/[\\/:*?"<>|\s]+/g, "-");

/** Was den Dateinamen einer festgeschriebenen Rechnung bestimmt */
export interface InvoiceFileFacts {
  kind: InvoiceKind;
  variant?: InvoiceVariant | null;
  number: string;
  language: Language;
  format: InvoiceFormat;
}

/**
 * Dateiname von PDF bzw. XML einer festgeschriebenen Rechnung in E-Mail und Download (#2400): Belegart in der Sprache
 * der Rechnung wie beim Entwurf und die Nummer, etwa „Rechnung-RE-2026-001.pdf“, „Invoice-RE-2026-1-ubl.xml“
 */
export function invoiceFilename(invoice: InvoiceFileFacts, file: "pdf" | "xml"): string {
  const stem = `${fileSafe(invoiceKindTitle(texts(invoice.language), invoice))}-${fileSafe(invoice.number)}`;
  if (file === "pdf") return `${stem}.pdf`;
  return `${stem}-${invoice.format === "xrechnung-ubl" ? "ubl" : "cii"}.xml`;
}
