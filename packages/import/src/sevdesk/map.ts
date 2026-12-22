import type { Cents } from "@haben/core";
import { lexDate, lexToBasisPoints, lexToCents, type ImportedPayments, type LegacyVoucher, type LegacyVoucherType } from "../lexoffice/map.ts";
import type { SevCommunicationWay, SevContact, SevContactAddress, SevCreditNote, SevDocumentPos, SevInvoice, SevVoucher, SevVoucherPos } from "./types.ts";
import { taxesFromPositions } from "./steuersaetze.ts";

/*
 * Reine Abbildungen der sevDesk-Antworten auf dieselben Strukturen wie beim Lexoffice-Import,
 * damit Archiv, Abgleich, offene Posten und Jahresexport beide Quellen gleich behandeln.
 *
 * Die Kennung eines Belegs ist "<art>/<id>" (invoice/123, creditnote/45, voucher/678):
 * sevDesk zählt die IDs je Objektart, eine Rechnung und ein Beleg können dieselbe Zahl haben.
 */

export interface SevImportedContact {
  sevdeskId: string;
  name: string;
  /** Nur eine eindeutige sevDesk-Kategorie; null ist keine belegte Kunden- oder Lieferantenrolle. */
  role: "customer" | "supplier" | null;
  kundennummer: string | null;
  strasse: string;
  plz: string;
  ort: string;
  /** ISO-Ländercode, Standard "DE" */
  land: string;
  email: string;
  ustId: string;
  steuernummer: string;
}

/** Text oder Zahl → Zahl; Leeres und Unlesbares ist 0. */
export function sevNumber(value: string | number | null | undefined): number {
  if (value == null || value === "") return 0;
  const n = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function cents(value: string | number | null | undefined): Cents {
  return lexToCents(sevNumber(value));
}

export function refId(ref: { id?: string | number | null } | null | undefined): string | null {
  return ref?.id == null || ref.id === "" ? null : String(ref.id);
}

function neg(n: number): number {
  return -n + 0;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function requireDate(primary: string | null | undefined, fallback: string | null | undefined, id: string): string {
  const d = lexDate(primary) ?? lexDate(fallback);
  if (!d) throw new Error(`sevDesk-Beleg ${id} hat kein Belegdatum`);
  return d;
}

// ------------------------------------------------------------ Kontakte

/** Ansprechpartner einer Organisation (parent gesetzt) sind keine eigenen Kontakte. */
export function isSevMainContact(c: SevContact): boolean {
  return refId(c.parent) === null;
}

export function mapSevContact(c: SevContact, address?: SevContactAddress, email?: SevCommunicationWay): SevImportedContact {
  // Contact-Tags der sevDesk-OpenAPI: Supplier 2, Customer 3, Partner 4, Prospect 28.
  // Partner und Interessent belegen keine der beiden Haben-Rollen: https://api.sevdesk.de/openapi.yaml
  const category = refId(c.category);
  const role = category === "2" ? "supplier" : category === "3" ? "customer" : null;
  const person = [c.surename, c.familyname]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(" ");
  return {
    sevdeskId: String(c.id),
    name: c.name?.trim() || person || `Kontakt ${c.id}`,
    role,
    // Wer in Haben Kunde wird (auch Partner und unklare Kategorien), behält die sevDesk-Nummer; die eigene Nummer
    // des Lieferanten ist weder unsere Kundennummer noch unsere Nummer bei ihm.
    kundennummer: role === "supplier" ? null : c.customerNumber?.trim() || null,
    strasse: address?.street?.trim() ?? "",
    plz: address?.zip?.trim() ?? "",
    ort: address?.city?.trim() ?? "",
    land: address?.country?.code?.trim().toUpperCase() || "DE",
    email: email?.value?.trim() ?? "",
    ustId: c.vatNumber?.trim() ?? "",
    steuernummer: c.taxNumber?.trim() ?? "",
  };
}

/** Erste Adresse bzw. Haupt-E-Mail je Kontakt. */
export function firstByContact<T extends { contact?: { id: string | number } | null; main?: unknown }>(items: Iterable<T>): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) {
    const contactId = refId(item.contact);
    if (!contactId) continue;
    const isMain = item.main === true || item.main === "1" || item.main === 1;
    if (!out.has(contactId) || isMain) out.set(contactId, item);
  }
  return out;
}

// ------------------------------------------------------------ Steuersätze

function positionAmounts(p: SevDocumentPos | SevVoucherPos): { net: Cents; tax: Cents } {
  const net = cents(p.sumNet ?? p.sumNetAccounting);
  const grossRaw = p.sumGross ?? p.sumGrossAccounting;
  const taxRaw = p.sumTax ?? p.sumTaxAccounting;
  const tax = taxRaw != null && taxRaw !== "" ? cents(taxRaw) : grossRaw != null && grossRaw !== "" ? cents(grossRaw) - net : 0;
  return { net, tax };
}

// ------------------------------------------------------------ Zahlungen

const PAID = 1000;
const PARTLY_PAID = 750;
const hasAmount = (paidAmount: string | number | null | undefined) => paidAmount != null && paidAmount !== "";

/**
 * Zahlungsstand ohne erfundene Einzelzahlungen: paidAmount/payDate belegen keine zeitliche Aufteilung. Ausgeglichen
 * ist payDate laut sevDesk-OpenAPI der Tag der Zahlung (https://api.sevdesk.de/openapi.yaml) und wird paidDate;
 * fehlt es, bleibt paidDate leer statt des Belegdatums. Nennt sevDesk eine Teilzahlung ohne Betrag (Gutschriften haben kein
 * paidAmount), ist sie teilweise bezahlt mit dem ganzen Betrag offen: So erkennt paymentHistoryIssue den ungeklärten Rest.
 */
function payments(statusCode: number, gross: Cents, paidAmount: string | number | null | undefined, payDate: string | null | undefined): ImportedPayments {
  const absGross = Math.abs(gross);
  if (statusCode === PARTLY_PAID && !hasAmount(paidAmount)) return { status: "partlyPaid", openAmount: gross + 0, paidDate: null, items: [] };
  let paid = Math.min(Math.abs(cents(paidAmount)), absGross);
  if (statusCode === PAID) paid = absGross;
  const open = absGross - paid;
  return {
    status: open === 0 ? "balanced" : paid > 0 ? "partlyPaid" : "open",
    openAmount: Math.sign(gross) * open + 0,
    paidDate: open === 0 ? lexDate(payDate) : null,
    items: [],
  };
}

/** Was sevDesk in der Belegliste zum Zahlungsstand nennt */
export type SevPaymentFields = Pick<SevInvoice, "status" | "paidAmount" | "payDate" | "sumGross">;

/**
 * Status und Zahlungsstand eines Belegs aus einem späteren Abruf der Belegliste (#2645), gerechnet gegen den archivierten
 * Betrag: Die Archivkopie bleibt, wie sie ist. Hat sevDesk den Beleg seitdem über einen anderen Betrag (`archivedSumGross`),
 * sagt eine Teilzahlung nicht, was vom archivierten Betrag offen ist.
 */
export function mapSevPaymentState(
  raw: SevPaymentFields,
  gross: Cents,
  archivedSumGross: SevInvoice["sumGross"],
): { status: string; payment: ImportedPayments } {
  const status = sevNumber(raw.status);
  const comparable = cents(raw.sumGross) === cents(archivedSumGross);
  return { status: statusName(status, String(raw.status ?? "")), payment: payments(status, gross, comparable ? raw.paidAmount : null, raw.payDate) };
}

/**
 * Führt sevDesk den Beleg in beiden Antworten gleich: bezahlt oder nicht, bezahlter Betrag (oder teilweise ohne Betrag), Zahldatum?
 * Bei einer Teilzahlung zählt auch der Belegbetrag: Von ihm hängt ab, was offen ist.
 */
export function sameSevPaymentState(a: SevPaymentFields, b: SevPaymentFields): boolean {
  const key = (r: SevPaymentFields) => {
    const status = sevNumber(r.status);
    const amount = status === PARTLY_PAID && !hasAmount(r.paidAmount) ? "teilweise" : Math.abs(cents(r.paidAmount));
    const partly = status !== PAID && amount !== 0;
    return `${status === PAID}|${amount}|${lexDate(r.payDate) ?? ""}|${partly ? cents(r.sumGross) : ""}`;
  };
  return key(a) === key(b);
}

function statusName(code: number, fallback: string): string {
  if (code === PAID) return "paid";
  if (code === 200 || code === 300 || code === 500 || code === 750 || code === 100) return "open";
  return fallback;
}

export interface SevMappedVoucher {
  voucher: LegacyVoucher;
  payment: ImportedPayments;
}

// ------------------------------------------------------------ Rechnungen

/** Entwürfe, wiederkehrende Vorlagen und Mahnungen sind keine Belege. */
export function isSevInvoiceImportable(i: SevInvoice): boolean {
  const status = sevNumber(i.status);
  if (status <= 100) return false;
  return !["WKR", "MA"].includes((i.invoiceType ?? "RE").toUpperCase());
}

// Das Brutto zeigt wie im Kopf des Belegs, ob die Positionen schon negativ stehen; das Netto kann null sein oder gegenläufig.
// Heben sie sich brutto auf, entscheidet die Steuer. Zeilen mit Gegenvorzeichen sind Rabatte oder Verrechnungen
function creditPositionSign(positions: SevDocumentPos[]): (n: number) => number {
  const amounts = positions.map(positionAmounts);
  const tax = amounts.reduce((sum, a) => sum + a.tax, 0);
  const gross = amounts.reduce((sum, a) => sum + a.net + a.tax, 0);
  const positive = (gross || tax) > 0;
  return (n) => (positive ? neg(n) : n);
}

export function mapSevInvoice(i: SevInvoice, positions: SevDocumentPos[]): SevMappedVoucher {
  const id = String(i.id);
  const invoiceType = (i.invoiceType ?? "RE").toUpperCase();
  // Storno: sevDesk schreibt die Beträge teils positiv, teils negativ – als Gutschrift immer negativ
  const storno = invoiceType === "SR";
  const type: LegacyVoucherType = storno ? "creditnote" : invoiceType === "AR" ? "downpaymentinvoice" : "invoice";
  const sign = (n: number) => (storno ? neg(Math.abs(n)) : n);
  const positionSign = storno ? creditPositionSign(positions) : (n: number) => n;

  const tax = sign(cents(i.sumTax));
  const gross = sign(cents(i.sumGross));
  const net = gross - tax;
  const taxes = taxesFromPositions(
    positions.map((p) => {
      const a = positionAmounts(p);
      return { rate: lexToBasisPoints(sevNumber(p.taxRate)), net: positionSign(a.net), tax: positionSign(a.tax) };
    }),
    net,
    tax,
  );

  const date = requireDate(i.invoiceDate, i.create, id);
  const term = sevNumber(i.timeToPay);
  const serviceFrom = lexDate(i.deliveryDate);
  const status = sevNumber(i.status);

  return {
    voucher: {
      lexofficeId: `invoice/${id}`,
      type,
      direction: "einnahme",
      number: i.invoiceNumber?.trim() ?? "",
      date,
      dueDate: !storno && term > 0 ? addDays(date, term) : null,
      serviceFrom,
      serviceTo: lexDate(i.deliveryDateUntil) ?? serviceFrom,
      status: statusName(status, String(i.status ?? "")),
      contactLexofficeId: refId(i.contact),
      contactName: (i.address ?? "").split(/\r?\n/)[0]!.trim(),
      currency: i.currency?.trim() || "EUR",
      net,
      tax,
      gross,
      taxes,
      categories: [],
      fileIds: [],
      remark: i.customerInternalNote?.trim() ?? "",
    },
    payment: payments(status, gross, i.paidAmount, i.payDate),
  };
}

export function isSevCreditNoteImportable(c: SevCreditNote): boolean {
  return sevNumber(c.status) > 100;
}

export function mapSevCreditNote(c: SevCreditNote, positions: SevDocumentPos[]): SevMappedVoucher {
  const id = String(c.id);
  const positionSign = creditPositionSign(positions);
  const tax = neg(Math.abs(cents(c.sumTax)));
  const gross = neg(Math.abs(cents(c.sumGross)));
  const net = gross - tax;
  const taxes = taxesFromPositions(
    positions.map((p) => {
      const a = positionAmounts(p);
      return { rate: lexToBasisPoints(sevNumber(p.taxRate)), net: positionSign(a.net), tax: positionSign(a.tax) };
    }),
    net,
    tax,
  );
  const date = requireDate(c.creditNoteDate, c.create, id);
  const serviceFrom = lexDate(c.deliveryDate);
  const status = sevNumber(c.status);
  return {
    voucher: {
      lexofficeId: `creditnote/${id}`,
      type: "creditnote",
      direction: "einnahme",
      number: c.creditNoteNumber?.trim() ?? "",
      date,
      dueDate: null,
      serviceFrom,
      serviceTo: serviceFrom,
      status: statusName(status, String(c.status ?? "")),
      contactLexofficeId: refId(c.contact),
      contactName: (c.address ?? "").split(/\r?\n/)[0]!.trim(),
      currency: c.currency?.trim() || "EUR",
      net,
      tax,
      gross,
      taxes,
      categories: [],
      fileIds: [],
      remark: c.customerInternalNote?.trim() ?? "",
    },
    payment: payments(status, gross, c.paidAmount, c.payDate),
  };
}

// ------------------------------------------------------------ Belege

/** Entwürfe und Vorlagen wiederkehrender Belege sind keine Belege. */
export function isSevVoucherImportable(v: SevVoucher): boolean {
  if (sevNumber(v.status) <= 50) return false;
  return (v.voucherType ?? "VOU").toUpperCase() !== "RV";
}

/**
 * Beleg aus der Buchhaltung. creditDebit D ist eine Einnahme, C eine Ausgabe: Die OpenAPI nennt nur „credit (C) or
 * debit (D)“, echte Antworten tragen bei C Aufwandskonten, bei D Erlöse und Erstattungen (#472). Negative Summen sind
 * Gutschriften und bleiben negativ, wie beim Lexoffice-Import.
 * Trinkgeld (`tip`) führt sevDesk außerhalb der Positionen in `sumGross` (#3629): Auf Ausgabebelegen als 0-%-Kategorie
 * auf dem Konto der Hauptposition (R 4.10 Abs. 5 EStR / § 4 Abs. 5 S. 1 Nr. 2 EStG); bei Einnahmen steuerpflichtig (UStAE 10.1 Abs. 5).
 */
export function mapSevVoucher(v: SevVoucher, positions: SevVoucherPos[]): SevMappedVoucher {
  const id = String(v.id);
  const income = (v.creditDebit ?? "C").toUpperCase() === "D";
  const tax = cents(v.sumTax);
  const gross = cents(v.sumGross);
  const net = gross - tax;
  const credit = gross < 0;
  const type: LegacyVoucherType = income ? (credit ? "salescreditnote" : "salesinvoice") : credit ? "purchasecreditnote" : "purchaseinvoice";

  const categories = positions.map((p) => {
    const a = positionAmounts(p);
    return {
      categoryId: refId(p.accountDatev) ?? refId(p.accountingType) ?? "",
      net: a.net,
      tax: a.tax,
      rate: lexToBasisPoints(sevNumber(p.taxRate)),
    };
  });
  const tip = income ? null : tipCategory(categories, cents(v.tip), gross);
  if (tip) categories.push(tip);
  const taxes = taxesFromPositions(
    categories.map(({ rate, net: n, tax: t }) => ({ rate, net: n, tax: t })),
    net,
    tax,
  );

  const date = requireDate(v.voucherDate, v.create, id);
  const serviceFrom = lexDate(v.deliveryDate);
  const status = sevNumber(v.status);
  const documentId = refId(v.document);

  return {
    voucher: {
      lexofficeId: `voucher/${id}`,
      type,
      direction: income ? "einnahme" : "ausgabe",
      number: v.description?.trim() ?? "",
      date,
      dueDate: lexDate(v.paymentDeadline),
      serviceFrom,
      serviceTo: lexDate(v.deliveryDateUntil) ?? serviceFrom,
      status: statusName(status, String(v.status ?? "")),
      contactLexofficeId: refId(v.supplier),
      contactName: v.supplierName?.trim() || v.supplierNameAtSave?.trim() || "",
      currency: v.currency?.trim() || "EUR",
      net,
      tax,
      gross,
      taxes,
      categories,
      fileIds: documentId ? [documentId] : [],
      remark: "",
    },
    payment: payments(status, gross, v.paidAmount, v.payDate),
  };
}

type VoucherCategory = LegacyVoucher["categories"][number];

/** Trinkgeld als Kategorie mit 0 % auf dem Konto der Hauptposition, mit dem Vorzeichen des Belegs; ohne Trinkgeld null */
function tipCategory(categories: readonly VoucherCategory[], tip: Cents, gross: Cents): VoucherCategory | null {
  if (tip === 0 || categories.length === 0) return null;
  const main = categories.reduce((best, c) => (Math.abs(c.net) > Math.abs(best.net) ? c : best));
  return { categoryId: main.categoryId, net: gross < 0 ? -Math.abs(tip) : Math.abs(tip), tax: 0, rate: 0 };
}
