import type { BasisPoints, Cents } from "@haben/core";
import type { ImportedPayments, LegacyVoucher, LegacyVoucherType } from "../lexoffice/map.ts";
import type { ExpenseCsvRow, InvoiceCsvRow } from "./csv.ts";
import type { PapierkramExportFile, PapierkramExportPaymentRow, PapierkramExportVoucher } from "./types.ts";

const ID_PREFIX = "papierkram-export/";
const ZERO: Cents = 0;
const ZERO_RATE: BasisPoints = 0;

function absCents(value: Cents): Cents {
  const amount: Cents = value < 0 ? -value : value;
  return amount;
}

function negate(value: Cents): Cents {
  const amount: Cents = -value;
  return amount;
}

function taxBuckets(net: Cents, tax: Cents, gross: Cents): LegacyVoucher["taxes"] {
  if (gross === 0 && net === 0 && tax === 0) return [];
  if (net === 0) return tax === 0 ? [] : [{ rate: ZERO_RATE, net, tax }];
  const rate: BasisPoints = Math.round((tax * 10_000) / net);
  if (rate < 0 || rate > 10_000) return [{ rate: ZERO_RATE, net, tax }];
  return [{ rate, net, tax }];
}

function invoiceType(typ: string, gross: Cents): LegacyVoucherType {
  const key = typ.toLowerCase();
  if (key.includes("abschlag") || key.includes("anzahlung")) return "downpaymentinvoice";
  if (gross < 0) return "creditnote";
  return "invoice";
}

function isPaidStatus(key: string): boolean {
  if (key === "paid") return true;
  if (!key.includes("bezahlt")) return false;
  return !key.includes("teil") && !key.includes("unbezahlt") && !key.includes("nicht bezahlt");
}

function invoiceDocumentStatus(status: string): string {
  const key = status.toLowerCase();
  if (key.includes("storn")) return "voided";
  if (isPaidStatus(key)) return "paid";
  if (key.includes("entwurf")) return "draft";
  return "unknown";
}

function expenseDocumentStatus(status: string): string {
  switch (status.toLowerCase()) {
    case "paid":
    case "unpaid":
    case "partially_paid":
      return status.toLowerCase();
    case "canceled":
    case "cancelled":
    case "deleted":
      return "voided";
    default:
      return "unknown";
  }
}

function paymentsFromRows(
  rows: PapierkramExportPaymentRow[],
  gross: Cents,
  fallback: { status: string; paid: Cents; paidDate: string | null },
): ImportedPayments {
  if (rows.length > 0) {
    const paidSigned = rows.reduce((sum, row) => sum + row.amount, 0);
    const paid = Math.abs(paidSigned);
    const open: Cents = Math.max(0, absCents(gross) - paid);
    const last = [...rows].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!;
    return {
      status: open === 0 ? "balanced" : paid > 0 ? "partlyPaid" : "open",
      openAmount: open,
      paidDate: open === 0 ? last.date : null,
      items: rows.map((row) => ({ type: "payment", date: row.date, amount: row.amount, account: null })),
    };
  }
  const statusKey = fallback.status.toLowerCase();
  if (statusKey.includes("teil") || statusKey === "partially_paid") {
    const paid = absCents(fallback.paid);
    const open: Cents = Math.max(0, absCents(gross) - paid);
    return { status: "partlyPaid", openAmount: open, paidDate: null, items: [] };
  }
  if (isPaidStatus(statusKey)) {
    return { status: "balanced", openAmount: ZERO, paidDate: fallback.paidDate, items: [] };
  }
  if (statusKey.includes("storn") || statusKey === "canceled" || statusKey === "cancelled") {
    return { status: "cancelled", openAmount: ZERO, paidDate: null, items: [] };
  }
  return { status: "open", openAmount: absCents(gross), paidDate: null, items: [] };
}

function remarkParts(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(" · ");
}

/** Abbildung einer Ausgangsrechnung; Semantik an #2434 (papierkram/rechnung.ts) angelehnt. */
export function mapInvoice(row: InvoiceCsvRow, paymentRows: PapierkramExportPaymentRow[], files: PapierkramExportFile[]): PapierkramExportVoucher {
  const gross = row.gross;
  const net = row.net;
  const tax = row.tax;
  const voucher: LegacyVoucher = {
    lexofficeId: `${ID_PREFIX}invoice/${row.number}`,
    type: invoiceType(row.typ, gross),
    direction: "einnahme",
    number: row.number,
    date: row.date,
    dueDate: row.dueDate,
    serviceFrom: null,
    serviceTo: null,
    status: invoiceDocumentStatus(row.status),
    contactLexofficeId: row.customerNumber || null,
    contactName: row.customer,
    currency: "EUR",
    net,
    tax,
    gross,
    taxes: taxBuckets(net, tax, gross),
    categories: [],
    fileIds: [],
    remark: remarkParts(row.subject, row.note),
  };
  return {
    kind: "invoice",
    voucher,
    payment: paymentsFromRows(paymentRows, gross, { status: row.status, paid: row.paid, paidDate: row.paidDate }),
    files,
    raw: { ...row.raw, source: "papierkram-export", kind: "invoice" },
  };
}

/**
 * Positives Brutto in Belege.csv: Kategorie entscheidet (#3023). Negativ bleibt Ausgabe.
 * Erlöse → Einnahme; Privat/Geldtransit → Neutral über `raw.privat` + Kategorie-`name`.
 */
type ExpenseKind = "ausgabe" | "ausgabe-gutschrift" | "einnahme" | "neutral";

function expenseKindFromCategory(categories: string, positiveGross: boolean): { kind: ExpenseKind; warning?: string } {
  if (!positiveGross) return { kind: "ausgabe" };
  const cat = categories.trim();
  if (!cat) return { kind: "ausgabe-gutschrift", warning: "Beleg mit positivem Brutto ohne Kategorie als Ausgabe-Gutschrift." };
  if (/geldtransit/i.test(cat) || /^privat/i.test(cat) || /privateinlage|privatentnahme/i.test(cat)) return { kind: "neutral" };
  if (/einnahme|erlös|erloes|provision|zins/i.test(cat)) return { kind: "einnahme" };
  return {
    kind: "ausgabe-gutschrift",
    warning: `Beleg mit positivem Brutto und unbekannter Kategorie „${cat}“ als Ausgabe-Gutschrift.`,
  };
}

/**
 * Abbildung eines Eingangsbelegs. Negative CSV-Beträge werden positiv (Richtung Ausgabe);
 * positives Brutto nach Kategorie (#3023). Semantik an #2434 und #2480.
 */
export function mapExpense(row: ExpenseCsvRow, paymentRows: PapierkramExportPaymentRow[], files: PapierkramExportFile[]): PapierkramExportVoucher {
  const signedGross = row.gross;
  const gross = absCents(signedGross);
  const net = absCents(row.net);
  const tax = absCents(row.tax);
  const { kind: expenseKind, warning } = expenseKindFromCategory(row.categories, signedGross > 0);
  const privatanteil = row.privateShare && row.privateShare !== "0" ? `Privatanteil ${row.privateShare}%` : "";
  const asIncome = expenseKind === "einnahme";
  const asCreditNote = expenseKind === "ausgabe-gutschrift";
  const asNeutral = expenseKind === "neutral";
  // Ausgabe-Gutschrift: negative Beträge; Einnahme/Neutral/Ausgabe: positiv
  const signedNet = asCreditNote ? negate(net) : net;
  const signedTax = asCreditNote ? negate(tax) : tax;
  const signedAbsGross = asCreditNote ? negate(gross) : gross;
  const taxes = taxBuckets(signedNet, signedTax, signedAbsGross);
  const categoryName = row.categories.trim();
  const categories = categoryName
    ? [{ categoryId: categoryName, name: categoryName, net: signedNet, tax: signedTax, rate: taxes[0]?.rate ?? ZERO_RATE }]
    : [];
  const voucher: LegacyVoucher = {
    lexofficeId: `${ID_PREFIX}expense/${row.number}`,
    type: asIncome ? "salesinvoice" : asCreditNote ? "purchasecreditnote" : "purchaseinvoice",
    direction: asIncome ? "einnahme" : "ausgabe",
    number: row.number,
    date: row.date,
    dueDate: row.dueDate,
    serviceFrom: null,
    serviceTo: null,
    status: expenseDocumentStatus(row.status),
    contactLexofficeId: null,
    contactName: row.supplier,
    currency: "EUR",
    net: signedNet,
    tax: signedTax,
    gross: signedAbsGross,
    taxes,
    categories,
    fileIds: [],
    remark: remarkParts(row.subject, row.note, privatanteil, row.categories, row.provenance ? `Herkunft ${row.provenance}` : ""),
  };
  const payment = paymentsFromRows(paymentRows, gross, {
    status: row.status,
    paid: row.status.toLowerCase() === "paid" ? gross : ZERO,
    paidDate: row.paidDate,
  });
  return {
    kind: "expense",
    voucher,
    payment,
    files,
    categoryWarning: warning,
    raw: {
      ...row.raw,
      source: "papierkram-export",
      kind: "expense",
      privatanteil: row.privateShare,
      herkunftsort: row.provenance,
      // Einzelunternehmen: legacyNeutralKind nutzt nur dieses Kennzeichen (#3023)
      privat: asNeutral,
    },
  };
}

export function paymentsForInvoice(rows: PapierkramExportPaymentRow[], number: string): PapierkramExportPaymentRow[] {
  return rows.filter((row) => row.invoiceNumber === number);
}

export function paymentsForExpense(rows: PapierkramExportPaymentRow[], number: string): PapierkramExportPaymentRow[] {
  return rows.filter((row) => row.expenseNumber === number);
}
