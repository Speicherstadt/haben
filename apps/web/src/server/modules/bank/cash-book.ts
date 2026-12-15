import { bareinnahmeText, cashEntryLabel, type Cents, kalenderjahrZeitraum } from "@haben/core";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { openingCash } from "../buchhaltung/index.ts";
import { gbrPartnerDerBuchung, loadCompany } from "../stammdaten/index.ts";

/** Kassenbuch eines Jahres mit Anfangsbestand und Bestand nach jeder Zeile */
export async function cashBook(year: number) {
  const rows = await db
    .select({
      id: schema.cashEntries.id,
      number: schema.cashEntries.number,
      date: schema.cashEntries.date,
      amount: schema.cashEntries.amount,
      kind: schema.cashEntries.kind,
      text: schema.cashEntries.text,
      documentId: schema.cashEntries.documentId,
      invoiceId: schema.cashEntries.invoiceId,
      invoiceNumber: schema.invoices.number,
      partnerNumber: gbrPartnerDerBuchung(),
      partnerName: schema.gbrPartners.name,
      taxTreatment: schema.cashEntries.taxTreatment,
      taxRate: schema.cashEntries.taxRate,
      reversesId: schema.cashEntries.reversesId,
    })
    .from(schema.cashEntries)
    .leftJoin(schema.invoices, eq(schema.invoices.id, schema.cashEntries.invoiceId))
    .leftJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.cashEntries.journalEntryId))
    .leftJoin(schema.gbrPartners, eq(schema.gbrPartners.id, gbrPartnerDerBuchung()))
    .orderBy(asc(schema.cashEntries.date), asc(schema.cashEntries.number));
  const start = kalenderjahrZeitraum(year).von;
  const end = kalenderjahrZeitraum(year + 1).von;
  // Eröffnungsbestand aus dem Journal (Eröffnung am 1. Januar) gehört zum Anfangsbestand seines Jahres
  const openings = await openingCash();
  const openingUntil = (date: string) => openings.filter((o) => o.date <= date).reduce((s, o) => s + o.amount, 0);
  const opening = rows.filter((r) => r.date < start).reduce((s, r) => s + r.amount, 0) + openingUntil(start);
  const reversed = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  let balance = opening;
  const entries = rows
    .filter((r) => r.date >= start && r.date < end)
    .map((r) => {
      balance += r.amount;
      return { ...r, balance, reversed: reversed.has(r.id) };
    });
  const { rechtsform } = await loadCompany();
  const current = rows.reduce((s, r) => s + r.amount, 0) + openingUntil("9999-12-31");
  return { year, rechtsform, opening, closing: balance, current, entries };
}

/** Gequotetes Textfeld; beginnt es mit = + - @, wird ein ' vorangestellt, damit Excel es nicht als Formel ausführt */
const csvText = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
const csvAmount = (cents: Cents) => (cents / 100).toFixed(2).replace(".", ",");

/** Kassenbuch als CSV (Semikolon, Dezimalkomma, UTF-8 mit BOM), wie die übrigen Exporte */
export async function cashBookCsv(year: number): Promise<string> {
  const book = await cashBook(year);
  const gbr = book.rechtsform === "gbr";
  const lines = [
    [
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
      ...(gbr ? ["Beteiligtennummer", "Gesellschafter"] : []),
    ]
      .map(csvText)
      .join(";"),
    [
      csvText(""),
      csvText(kalenderjahrZeitraum(year).von),
      csvText("Anfangsbestand"),
      csvText(""),
      "",
      "",
      csvAmount(book.opening),
      csvText(""),
      csvText(""),
      csvText(""),
      csvText(""),
      ...(gbr ? [csvText(""), csvText("")] : []),
    ].join(";"),
    ...book.entries.map((e) =>
      [
        String(e.number),
        csvText(e.date),
        csvText(cashEntryLabel(e.kind, book.rechtsform)),
        csvText(e.text),
        e.amount > 0 ? csvAmount(e.amount) : "",
        e.amount < 0 ? csvAmount(-e.amount) : "",
        csvAmount(e.balance),
        csvText(e.documentId ?? ""),
        csvText(e.reversesId ?? ""),
        csvText(e.invoiceNumber ?? ""),
        csvText(e.taxTreatment && e.taxRate !== null ? bareinnahmeText({ behandlung: e.taxTreatment, steuersatz: e.taxRate }) : ""),
        ...(gbr ? [e.partnerNumber ?? "", csvText(e.partnerName ?? "")] : []),
      ].join(";"),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
