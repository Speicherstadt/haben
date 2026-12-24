import { type BasisPoints, taxIncluded } from "@haben/core";
import { AUTOMATIC, BU_RATES, parseDatevBuchungsstapel, shortAccount, type Kontenrahmen } from "../datev.ts";
import { parseDate, parseGermanRate } from "../text.ts";
import { stapelJeWirtschaftsjahr } from "../datev-mehrjahr.ts";
import type { LegacyVoucher } from "../lexoffice/map.ts";
import { joinRows } from "./datev-info.ts";
import { directionOf, type DirectionMapping } from "./direction.ts";
import { entpackBudget } from "../entpack-grenze.ts";
import { readBbRows, readExportFiles, readReceiptFiles, type ExportPart } from "./export-files.ts";
import { assignReceipts } from "./receipts.ts";
import type { BuchhaltungsbutlerJoinedRow, BuchhaltungsbutlerPreview, BuchhaltungsbutlerVoucher } from "./types.ts";
import { BuchhaltungsbutlerError } from "./types.ts";

/** `ohneBelege`: Der Stapel darf ohne Belege kommen, alle Buchungen gelten dann als „ohne Beleg“ */
export function previewBuchhaltungsbutlerExport(parts: ExportPart[], skr: Kontenrahmen, { ohneBelege = false } = {}): BuchhaltungsbutlerPreview {
  // Ein Budget für alle Teile und die Belege.zip darin zusammen
  const budget = entpackBudget(parts.reduce((sum, part) => sum + part.bytes.length, 0));
  const files = readExportFiles(parts, budget, ohneBelege);
  const stack = parseDatevBuchungsstapel(files.datev, { mehrereJahre: true });
  const rows = joinRows(files.bb ? readBbRows(files.bb) : null, stack.bookings);
  const archive = readReceiptFiles(files.receipts ?? {}, budget);
  const withReceipt = files.receipts ? rows.filter((row) => row.info.url !== "" || row.info.guid !== "") : [];
  const receiptsByBooking = assignReceipts(withReceipt, archive);
  const used = new Set([...receiptsByBooking.values()].flat());
  // document.xml nennt auch Belege zu Buchungen außerhalb dieses Stapels, etwa des anderen Jahres eines aufgeteilten Exports
  const guids = new Set(rows.map((row) => row.info.guid));
  const elsewhere = new Set([...archive.byGuid].flatMap(([guid, names]) => (guids.has(guid) ? [] : names)));
  const unused = [...archive.byName.values()].filter((file) => !used.has(file));
  const stray = unused.find((file) => !elsewhere.has(file.filename));
  if (stray) throw new BuchhaltungsbutlerError(`Belege.zip: Datei „${stray.filename}“ gehört zu keiner Buchung mit Beleg-URL im DATEV-Export.`);
  const skipped = unused.length;
  const jahresstapel = stapelJeWirtschaftsjahr(stack);
  const stapelVon = new Map(jahresstapel.flatMap((s) => s.bookings.map((b) => [b, s] as const)));
  // Nur Belege mit PDF: Buchungen ohne Beleg stehen vollständig im DATEV-Buchungsstapel, aus dem auch der Jahresabgleich rechnet
  const mapped = withReceipt.map((row) => {
    const stapel = stapelVon.get(row.datev)!;
    return { stapel, item: mapVoucher(row, directionOf(row, skr), receiptsByBooking.get(row.info.bookingId)!, stapel.jahr, skr) };
  });
  const vouchers = mapped.map(({ item }) => item);
  const jahre = jahresstapel.map((stapel) => {
    const { jahr, dateFrom, dateTo, bookings } = stapel;
    // Nicht nach `jahr`: Bei abweichendem Wirtschaftsjahr können zwei Stapel im selben Kalenderjahr beginnen
    const items = mapped.filter((m) => m.stapel === stapel).map((m) => m.item);
    const withoutReceipt = bookings.length - items.length;
    return { year: jahr, dateFrom, dateTo, bookings: bookings.length, vouchers: items.length, files: fileCount(items), withoutReceipt };
  });
  const warnings: string[] = [];
  if (files.ignored.length > 0) warnings.push(`Aus dem Export nicht gelesen: ${files.ignored.join(", ")}.`);
  if (skipped > 0) warnings.push(`${skipped} Dateien in Belege.zip gehören laut document.xml zu Buchungen außerhalb dieses Stapels und bleiben weg.`);
  const withoutNumber = vouchers.filter((item) => !item.voucher.number).length;
  if (withoutNumber > 0) warnings.push(`${withoutNumber} Belege haben keine Rechnungsnummer und sind nur über Kontakt und Datum suchbar.`);
  const withoutContact = vouchers.filter((item) => !item.voucher.contactName).length;
  if (withoutContact > 0) warnings.push(`${withoutContact} Belege haben keine Gegenpartei im Export.`);
  return {
    year: jahre[0]!.year,
    jahre,
    dateFrom: stack.header.dateFrom,
    dateTo: stack.header.dateTo,
    bookings: rows.length,
    vouchers,
    files: fileCount(vouchers),
    withoutReceipt: rows.length - withReceipt.length,
    multipleFiles: vouchers.filter((item) => item.files.length > 1).length,
    ohneBelege: files.receipts === null,
    warnings,
  };
}

const fileCount = (items: BuchhaltungsbutlerVoucher[]) => items.reduce((sum, item) => sum + item.files.length, 0);

function mapVoucher(
  row: BuchhaltungsbutlerJoinedRow,
  mapping: DirectionMapping,
  files: BuchhaltungsbutlerVoucher["files"],
  year: number,
  skr: Kontenrahmen,
): BuchhaltungsbutlerVoucher {
  // Geldtransit, Privates und Zahlungen tragen keine Umsatzsteuer, auch wenn die Beleginfo einen Satz nennt
  const rate = mapping.neutral ? 0 : taxRate(row, mapping.categoryAccount, skr);
  const sign = mapping.positive ? 1 : -1;
  const gross = sign * row.datev.amount;
  const tax = sign * taxIncluded(row.datev.amount, rate);
  const net = gross - tax;
  const type = mapping.direction === "einnahme" ? (mapping.positive ? "invoice" : "creditnote") : mapping.positive ? "purchaseinvoice" : "purchasecreditnote";
  const taxType = taxTypeOf(row, mapping.direction);
  const number = row.datev.voucherField1 || row.bb.Rechnungsnummern || row.info.invoiceNumber;
  const documentDate = parseDate(row.info.documentDate) ?? row.datev.date;
  const serviceFrom = parseDate(row.bb.Leistungsdatum ?? "") ?? documentDate;
  const raw = {
    bb: row.bb,
    datev: row.datev.raw,
    info: row.info.raw,
    taxType,
    taxConditions: { taxType },
    // Geldtransit, Privates oder Zahlung: keine Ausgangsrechnung, auch wenn die Richtung „einnahme“ ist
    neutral: mapping.neutral,
  };
  const voucher: LegacyVoucher = {
    lexofficeId: `booking/${year}/${row.info.bookingId}`,
    type,
    direction: mapping.direction,
    number,
    date: documentDate,
    dueDate: null,
    serviceFrom,
    serviceTo: serviceFrom,
    status: "archiviert",
    contactLexofficeId: null,
    contactName: row.info.contactName || row.bb.Gegenpartei || "",
    currency: row.bb.Währung || row.datev.currency,
    net,
    tax,
    gross,
    taxes: [{ rate, net, tax }],
    categories: [{ categoryId: mapping.categoryAccount, net, tax, rate }],
    fileIds: [],
    remark: row.bb.Kommentar || row.bb.Buchungstext || row.datev.text,
  };
  return { voucher, bookingId: row.info.bookingId, files, raw, neutral: mapping.neutral };
}

function taxRate(row: BuchhaltungsbutlerJoinedRow, account: string, skr: Kontenrahmen): BasisPoints {
  // Mehrere Belege an einer Buchung: je Beleg ein Satz, mit Komma und Leerzeichen getrennt („19, 0“). Ein gemeinsamer Satz
  // gilt; verschiedene beschreiben nicht die Buchung, dann der Satz, mit dem sie gebucht ist.
  const rates = [...new Set((row.info.taxRateText || row.bb.Umsatzsteuer || "").split(/,\s+/))];
  const text = rates.length === 1 ? rates[0] : "";
  if (text) {
    const rate = parseGermanRate(text);
    if (rate === null || rate < 0) throw new BuchhaltungsbutlerError(`Buchung ${row.info.bookingId}: ungültiger Steuersatz „${text}“.`);
    return rate;
  }
  // BU_RATES und AUTOMATIC nennen den Satz in Prozent, Steuersätze sind Basispunkte; ohne BU-Schlüssel rechnet DATEV auf
  // Automatikkonten die Steuer selbst (die kurze Liste aus datev-konten.ts, nicht die vollständige aus datev-automatikkonten.ts)
  const bu = row.datev.buKey.trim().replace(/^0+/, "");
  const percent = bu === "" ? AUTOMATIC[skr][shortAccount(account)] : BU_RATES[bu];
  return (percent ?? 0) * 100;
}

function taxTypeOf(row: BuchhaltungsbutlerJoinedRow, direction: "einnahme" | "ausgabe"): string {
  if (direction !== "einnahme") return "net";
  const bu = row.datev.buKey.trim().replace(/^0+/, "");
  // Ohne BU-Schlüssel rechnet DATEV auf Automatikkonten (SKR03 8400/8300, SKR04 4400/4300) die Steuer selbst: regulär
  if (bu === "" || bu === "2" || bu === "3") return "net";
  return `bb:${bu || "unbekannt"}`;
}
