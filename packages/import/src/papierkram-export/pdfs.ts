import type { PapierkramExportFile } from "./types.ts";

const base = (path: string) => path.split(/[\\/]/).pop() ?? path;
const MAX_PDF_BYTES = 20 * 1024 * 1024;

function isPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 5 &&
    bytes.byteLength <= MAX_PDF_BYTES &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

/** SEPA-Ordner und Entwurfs-PDFs gehören nicht zum Umzug (#2480). */
export function isSepaPath(path: string): boolean {
  return /(^|[\\/])sepa[^\\/]*[\\/]/i.test(path) || /lastschriftmandat/i.test(path);
}

export function isDraftInvoicePdf(filename: string): boolean {
  return /^Rechnung_Entwurf_/i.test(filename);
}

/**
 * Beleg-PDF: `{nummer}_1.pdf`, weitere Anhänge `{nummer}_2.pdf` …
 * Rechnungs-/Angebots-/Lieferschein-/Mahnungs-PDF: `<Prefix>_<nr>_<Kunde>_<YYYY-MM-DD|YYYY_MM_DD>.pdf`
 * (Nummer bis zum ersten `_` nach dem Prefix; Datum am Ende mit `-` oder `_`)
 */
export function matchExpensePdf(filename: string): { number: string; index: number } | null {
  if (/^(Rechnung|Angebot|Lieferschein|Mahnung)_/i.test(filename)) return null;
  const match = /^(.+)_(\d+)\.pdf$/i.exec(filename);
  if (!match) return null;
  return { number: match[1]!, index: Number(match[2]) };
}

function matchPrefixedPdf(filename: string, prefix: string): { number: string } | null {
  const match = new RegExp(`^${prefix}_(.+)_\\d{4}[-_]\\d{2}[-_]\\d{2}\\.pdf$`, "i").exec(filename);
  if (!match) return null;
  const rest = match[1]!;
  const sep = rest.indexOf("_");
  if (sep <= 0) return null;
  return { number: rest.slice(0, sep) };
}

export function matchInvoicePdf(filename: string): { number: string } | null {
  if (isDraftInvoicePdf(filename)) return null;
  return matchPrefixedPdf(filename, "Rechnung");
}

export function matchOfferPdf(filename: string): { number: string } | null {
  return matchPrefixedPdf(filename, "Angebot");
}

export function matchDeliveryNotePdf(filename: string): { number: string } | null {
  return matchPrefixedPdf(filename, "Lieferschein");
}

export function matchDunningPdf(filename: string): { number: string } | null {
  return matchPrefixedPdf(filename, "Mahnung");
}

export interface PapierkramPdfIndex {
  invoices: Map<string, PapierkramExportFile[]>;
  expenses: Map<string, PapierkramExportFile[]>;
  offers: Map<string, PapierkramExportFile[]>;
  deliveryNotes: Map<string, PapierkramExportFile[]>;
  dunnings: Map<string, PapierkramExportFile[]>;
  warnings: string[];
  unused: string[];
}

function pushPdf(map: Map<string, PapierkramExportFile[]>, number: string, path: string, filename: string, bytes: Uint8Array) {
  const list = map.get(number) ?? [];
  list.push({ path, filename, bytes, role: list.length === 0 ? "pdf" : "anhang" });
  map.set(number, list);
}

/** Ordnet PDF-Dateien aus dem ZIP den Beleg-, Rechnungs- und Auftragsnummern zu. */
export function indexPdfs(files: Record<string, Uint8Array>): PapierkramPdfIndex {
  const invoices = new Map<string, PapierkramExportFile[]>();
  const expenses = new Map<string, PapierkramExportFile[]>();
  const offers = new Map<string, PapierkramExportFile[]>();
  const deliveryNotes = new Map<string, PapierkramExportFile[]>();
  const dunnings = new Map<string, PapierkramExportFile[]>();
  const warnings: string[] = [];
  const unused: string[] = [];
  const invalid: string[] = [];

  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith("/") || path.endsWith("\\")) continue;
    if (isSepaPath(path)) continue;
    const filename = base(path);
    if (!/\.pdf$/i.test(filename)) continue;
    if (isDraftInvoicePdf(filename)) continue;
    if (!isPdfBytes(bytes)) {
      invalid.push(filename);
      continue;
    }

    const invoice = matchInvoicePdf(filename);
    if (invoice) {
      pushPdf(invoices, invoice.number, path, filename, bytes);
      continue;
    }
    const offer = matchOfferPdf(filename);
    if (offer) {
      pushPdf(offers, offer.number, path, filename, bytes);
      continue;
    }
    const delivery = matchDeliveryNotePdf(filename);
    if (delivery) {
      pushPdf(deliveryNotes, delivery.number, path, filename, bytes);
      continue;
    }
    const dunning = matchDunningPdf(filename);
    if (dunning) {
      pushPdf(dunnings, dunning.number, path, filename, bytes);
      continue;
    }

    const expense = matchExpensePdf(filename);
    if (expense) {
      const list = expenses.get(expense.number) ?? [];
      list.push({
        path,
        filename,
        bytes,
        role: expense.index <= 1 && list.every((f) => f.role !== "pdf") ? "pdf" : "anhang",
      });
      expenses.set(expense.number, list);
      continue;
    }

    unused.push(filename);
  }

  for (const [number, list] of expenses) {
    list.sort((a, b) => a.filename.localeCompare(b.filename, "de"));
    if (!list.some((f) => f.role === "pdf") && list[0]) list[0] = { ...list[0], role: "pdf" };
    expenses.set(number, list);
  }

  if (invalid.length > 0) {
    warnings.push(
      `${invalid.length} Datei(en) übersprungen (kein gültiges PDF oder größer als 20 MB): ${invalid.slice(0, 5).join(", ")}${invalid.length > 5 ? " …" : ""}`,
    );
  }
  if (unused.length > 0) {
    warnings.push(`${unused.length} PDF(s) ohne Zuordnung: ${unused.slice(0, 5).join(", ")}${unused.length > 5 ? " …" : ""}`);
  }

  return { invoices, expenses, offers, deliveryNotes, dunnings, warnings, unused };
}
