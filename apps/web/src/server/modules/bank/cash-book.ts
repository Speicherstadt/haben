import {
  bareinnahmeAnteil,
  bareinnahmeText,
  bwaZeitraum,
  cashBookContraAccounts,
  cashBookFilename,
  cashBookRateText,
  cashEntryLabel,
  recordedTaxShares,
  type CashBookReportEntry,
  type CashBookTax,
  type Cents,
  type InvoiceTotals,
  type Zeitraum,
} from "@haben/core";
import { buildCashBookPdf, fileSafe } from "@haben/dokumente";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "../../db/index.ts";
import { openingCash } from "../buchhaltung/index.ts";
import { invoiceTotalsById, mixNachVerrechnungen } from "../rechnungen/index.ts";
import { gbrPartnerDerBuchung, loadCompany } from "../stammdaten/index.ts";

/*
 * Kassenbuch lesen: die Zeilen eines Zeitraums für Seite, CSV und PDF (#3363). Geschrieben wird in cash.ts, cash-invoice.ts
 * und cash-income.ts.
 */

/** Kassenbuch eines Jahres oder Zeitraums mit Anfangsbestand und Bestand nach jeder Zeile */
export async function cashBook(periode: number | Zeitraum) {
  const zeitraum = typeof periode === "number" ? bwaZeitraum("jahr", periode) : periode;
  const rows = await cashRows();
  // Eröffnungsbestand aus dem Journal (Eröffnung am 1. Januar) gehört zum Anfangsbestand seines Zeitraums
  const openings = await openingCash();
  const openingUntil = (date: string) => openings.filter((o) => o.date <= date).reduce((s, o) => s + o.amount, 0);
  const opening = rows.filter((r) => r.date < zeitraum.von).reduce((s, r) => s + r.amount, 0) + openingUntil(zeitraum.von);
  const reversed = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  let balance = opening;
  const entries = rows
    .filter((r) => r.date >= zeitraum.von && r.date <= zeitraum.bis)
    .map((r) => {
      balance += r.amount;
      return { ...r, balance, reversed: reversed.has(r.id) };
    });
  const { rechtsform, kontenrahmen } = await loadCompany();
  const current = rows.reduce((s, r) => s + r.amount, 0) + openingUntil("9999-12-31");
  return { zeitraum, rechtsform, kontenrahmen, opening, closing: balance, current, entries };
}

/** Alle Zeilen der Kasse nach Datum; der Beleg auch an der Gegenzeile, die selbst nur auf die stornierte Zeile verweist */
async function cashRows() {
  const original = alias(schema.cashEntries, "original");
  return db
    .select({
      id: schema.cashEntries.id,
      number: schema.cashEntries.number,
      date: schema.cashEntries.date,
      amount: schema.cashEntries.amount,
      kind: schema.cashEntries.kind,
      text: schema.cashEntries.text,
      documentId: schema.cashEntries.documentId,
      sourceDocumentId: schema.documents.id,
      documentNumber: schema.documents.invoiceNumber,
      invoiceId: schema.cashEntries.invoiceId,
      invoiceNumber: schema.invoices.number,
      partnerNumber: gbrPartnerDerBuchung(),
      partnerName: schema.gbrPartners.name,
      taxTreatment: schema.cashEntries.taxTreatment,
      taxRate: schema.cashEntries.taxRate,
      reversesId: schema.cashEntries.reversesId,
      journalEntryId: schema.cashEntries.journalEntryId,
    })
    .from(schema.cashEntries)
    .leftJoin(original, eq(original.id, schema.cashEntries.reversesId))
    .leftJoin(schema.documents, eq(schema.documents.id, sql`coalesce(${schema.cashEntries.documentId}, ${original.documentId})`))
    .leftJoin(schema.invoices, eq(schema.invoices.id, schema.cashEntries.invoiceId))
    .leftJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.cashEntries.journalEntryId))
    .leftJoin(schema.gbrPartners, eq(schema.gbrPartners.id, gbrPartnerDerBuchung()))
    .orderBy(asc(schema.cashEntries.date), asc(schema.cashEntries.number));
}

type CashBook = Awaited<ReturnType<typeof cashBook>>;
type CashBookEntry = CashBook["entries"][number];

/** Die Zeilen des Berichts mit Bezeichnung, Nummer des Vorgangs und enthaltener Umsatzsteuer, in der Reihenfolge des Kassenbuchs */
async function reportEntries(book: CashBook): Promise<CashBookReportEntry[]> {
  const taxesOf = await includedTaxes(book.entries);
  const contraAccountsOf = await contraAccounts(book);
  return book.entries.map((e) => ({
    number: e.number,
    date: e.date,
    label: cashEntryLabel(e.kind, book.rechtsform),
    text: e.text,
    reference: e.invoiceNumber ?? e.documentNumber ?? "",
    amount: e.amount,
    balance: e.balance,
    contraAccounts: contraAccountsOf(e),
    taxes: taxesOf(e),
    taxNote: e.taxTreatment && e.taxTreatment !== "regulaer" ? bareinnahmeText({ behandlung: e.taxTreatment, steuersatz: 0 }) : "",
    reversed: e.reversed,
    partner: e.partnerName ? `${e.partnerNumber} ${e.partnerName}` : "",
  }));
}

/** Gegenkonten je Zeile, wie sie im Journal stehen; übernommene Bewegungen ohne eigene Buchung haben keine */
async function contraAccounts({ entries, kontenrahmen }: CashBook): Promise<(e: CashBookEntry) => string[]> {
  const ids = entries.flatMap((e) => (e.journalEntryId ? [e.journalEntryId] : []));
  if (ids.length === 0) return () => [];
  const { entryId, account, debit, credit } = schema.journalLines;
  const lines = await db.select({ entryId, account, debit, credit }).from(schema.journalLines).where(inArray(entryId, ids));
  const byEntry = new Map<string, typeof lines>(ids.map((id) => [id, []]));
  for (const line of lines) byEntry.get(line.entryId)?.push(line);
  return (e) => cashBookContraAccounts(kontenrahmen, byEntry.get(e.journalEntryId ?? "") ?? []);
}

/**
 * Im Betrag enthaltene Umsatzsteuer je Zeile: bei der Bareinnahme ohne Rechnung aus ihrem Satz, bei der Rechnung der
 * gebuchte Anteil der Zahlung, beim Beleg seine Beträge. Schuldet man die Steuer selbst (§ 13b, Erwerb), ist sie nicht
 * im bezahlten Betrag enthalten.
 */
async function includedTaxes(entries: readonly CashBookEntry[]): Promise<(e: CashBookEntry) => CashBookTax[]> {
  const invoiceIds = [...new Set(entries.flatMap((e) => (e.invoiceId ? [e.invoiceId] : [])))];
  const documentIds = [...new Set(entries.flatMap((e) => (e.sourceDocumentId ? [e.sourceDocumentId] : [])))];
  const totals = invoiceIds.length > 0 ? await invoiceTotalsById(invoiceIds) : new Map<string, InvoiceTotals>();
  // Nach einer Verrechnung gilt der Mix des Rests, wie in Voranmeldung und Zahlungsstand
  const mixes = await mixNachVerrechnungen(totals, db);
  const shares = new Map(
    invoiceIds.length > 0
      ? (
          await db
            .select({
              id: schema.cashEntries.id,
              invoiceId: schema.cashEntries.invoiceId,
              shares: schema.cashEntries.taxShares,
              sharesInvoiceId: schema.cashEntries.taxSharesInvoiceId,
            })
            .from(schema.cashEntries)
            .where(inArray(schema.cashEntries.invoiceId, invoiceIds))
        ).map((r) => [r.id, r.sharesInvoiceId === r.invoiceId ? r.shares : null] as const)
      : [],
  );
  const documentTaxes =
    documentIds.length > 0
      ? await db
          .select({
            documentId: schema.documentAmounts.documentId,
            rate: schema.documentAmounts.taxRate,
            tax: schema.documentAmounts.tax,
            reverseCharge: schema.documents.reverseCharge,
          })
          .from(schema.documentAmounts)
          .innerJoin(schema.documents, eq(schema.documents.id, schema.documentAmounts.documentId))
          .where(inArray(schema.documentAmounts.documentId, documentIds))
      : [];
  return (e) => {
    const taxes = (): CashBookTax[] => {
      if (e.taxTreatment && e.taxRate !== null) {
        return [{ rate: e.taxRate, tax: bareinnahmeAnteil({ behandlung: e.taxTreatment, steuersatz: e.taxRate }, e.amount).tax }];
      }
      const total = e.invoiceId ? totals.get(e.invoiceId) : undefined;
      if (total) return recordedTaxShares(total, e.amount, shares.get(e.id), mixes.get(e.invoiceId!));
      // Der Beleg verlässt die Kasse, seine Gegenzeile kommt zurück
      const sign = e.reversesId ? 1 : -1;
      return documentTaxes.filter((t) => t.documentId === e.sourceDocumentId && !t.reverseCharge).map((t) => ({ rate: t.rate, tax: sign * t.tax }));
    };
    return taxes()
      .filter((t) => t.rate !== 0)
      .map(({ rate, tax }) => ({ rate, tax }))
      .sort((a, b) => b.rate - a.rate);
  };
}

/** Gequotetes Textfeld; beginnt es mit = + - @, wird ein ' vorangestellt, damit Excel es nicht als Formel ausführt */
const csvText = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
const csvAmount = (cents: Cents) => (cents / 100).toFixed(2).replace(".", ",");

const CSV_COLUMNS = [
  "Nr.",
  "Datum",
  "Art",
  "Text",
  "Einnahme",
  "Ausgabe",
  "Bestand",
  "Beleg-ID",
  "Storno von",
  "Rechnung",
  "Steuer",
  "Belegnummer",
  "Umsatzsteuer",
  "Gegenkonto",
];

/** Kassenbuch als CSV (Semikolon, Dezimalkomma, UTF-8 mit BOM), wie die übrigen Exporte */
export async function cashBookCsv(periode: number | Zeitraum): Promise<string> {
  const book = await cashBook(periode);
  const report = await reportEntries(book);
  const gbr = book.rechtsform === "gbr";
  const empty = csvText("");
  const lines = [
    [...CSV_COLUMNS, ...(gbr ? ["Beteiligtennummer", "Gesellschafter"] : [])].map(csvText),
    [
      ...[empty, csvText(book.zeitraum.von), csvText("Anfangsbestand"), empty],
      ...["", "", csvAmount(book.opening)],
      ...[empty, empty, empty, empty, empty, "", empty, ...(gbr ? [empty, empty] : [])],
    ],
    ...book.entries.map((e, i) => {
      const { label, taxes, taxNote, contraAccounts } = report[i]!;
      return [
        String(e.number),
        csvText(e.date),
        csvText(label),
        csvText(e.text),
        e.amount > 0 ? csvAmount(e.amount) : "",
        e.amount < 0 ? csvAmount(-e.amount) : "",
        csvAmount(e.balance),
        csvText(e.documentId ?? ""),
        csvText(e.reversesId ?? ""),
        csvText(e.invoiceNumber ?? ""),
        csvText(taxNote || taxes.map((t) => cashBookRateText(t.rate)).join(" und ")),
        csvText(e.documentNumber ?? ""),
        taxes.length > 0 ? csvAmount(taxes.reduce((sum, t) => sum + t.tax, 0)) : "",
        csvText(contraAccounts.join(" und ")),
        ...(gbr ? [e.partnerNumber ?? "", csvText(e.partnerName ?? "")] : []),
      ];
    }),
  ];
  return `\uFEFF${lines.map((l) => l.join(";")).join("\r\n")}\r\n`;
}

/** Kassenbuch als PDF (#3363) */
export async function cashBookPdf(periode: number | Zeitraum, today: string): Promise<Uint8Array> {
  const book = await cashBook(periode);
  const { name } = await loadCompany();
  const { zeitraum, kontenrahmen, opening, closing } = book;
  return buildCashBookPdf({ firma: name.trim(), kontenrahmen, zeitraum, stand: today, opening, closing, entries: await reportEntries(book) });
}

export type CashBookFile = { format: "csv"; csv: string; filename: string } | { format: "pdf"; pdf: Uint8Array; filename: string };

/** Download von der Seite Kasse, der Betrieb im Namen der Datei wie bei der BWA */
export async function cashBookFile(zeitraum: Zeitraum, format: "csv" | "pdf", today: string): Promise<CashBookFile> {
  const { name } = await loadCompany();
  const filename = cashBookFilename(zeitraum, format, fileSafe(name.trim()));
  if (format === "csv") return { format, csv: await cashBookCsv(zeitraum), filename };
  return { format, pdf: await cashBookPdf(zeitraum, today), filename };
}
