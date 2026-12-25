import type { Cents, InvoiceDocumentType } from "@haben/core";
import { authorData, recipientLines, senderLine } from "./anschrift.ts";
import { companyFilename } from "./dateiname.ts";
import { accountHolder, formatIban } from "./format.ts";
import { invoiceKindTitle, texts, type Language } from "./i18n.ts";
import { footerData, renderBlattPdf, showsCustomerNumber, templateLabels } from "./pdf.ts";
import type { Buyer, InvoiceDocument, InvoiceKind, InvoiceVariant, Letterhead, Seller } from "./types.ts";

/*
 * Übersicht offener Rechnungen eines Kunden (#4060) im Briefbogen: je Rechnung Datum, Fälligkeit, Betrag, was schon
 * beglichen ist, und der offene Rest, darunter die Summe je Währung und das Konto. Eine Auskunft: ohne Umsatzsteuer, ohne
 * Belegnummer, ohne Gebühren und ohne GiroCode, damit sie niemand für eine Rechnung oder eine Mahnung hält.
 */

export interface OffeneRechnung extends Pick<InvoiceDocument, "factoring"> {
  kind: InvoiceKind;
  variant?: InvoiceVariant | null;
  documentType?: InvoiceDocumentType | null;
  number: string;
  /** ISO-Daten */
  issueDate: string;
  dueDate: string;
  currency: string;
  /** In der Währung der Rechnung; Storno, Korrektur und Guthaben negativ */
  gross: Cents;
  open: Cents;
  /** Rest in Fremdwährung nach einer Teilzahlung, zum Kurs der Rechnung aus Euro gerechnet */
  umgerechnet: boolean;
  ueberfaellig: boolean;
  /** Storno und Korrektur: Nummer der Rechnung, zu der sie gehören */
  zuRechnung?: string | null;
  paymentMethod: "ueberweisung" | "lastschrift" | "bereits_bezahlt";
}

export interface OffeneRechnungenDocument extends Letterhead {
  /** Stand (ISO) */
  date: string;
  language: Language;
  seller: Seller;
  buyer: Buyer;
  /** In der Reihenfolge des Blatts */
  rechnungen: OffeneRechnung[];
  /** Offen je Währung */
  summen: { waehrung: string; offen: Cents }[];
}

const LABELS = {
  de: {
    title: "Übersicht offener Rechnungen",
    file: "Offene-Rechnungen",
    asOf: (date: string) => `Stand ${date}`,
    columns: ["Beleg", "Datum", "Fällig", "Betrag", "Beglichen", "Offen"],
    salutation: "Guten Tag,",
    intro: (date: string) => `am ${date} sind bei uns folgende Rechnungen offen:`,
    overdue: "überfällig",
    relatingTo: (number: string) => `zu Rechnung ${number}`,
    refund: (number: string) => `Erstattung zu Rechnung ${number}`,
    credit: "Guthaben aus einer Überzahlung",
    converted: "Rest zum Kurs der Rechnung umgerechnet",
    directDebit: "laut Rechnung per Lastschrift",
    paid: "laut Rechnung bereits bezahlt",
    total: "Offen gesamt",
    totalIn: (currency: string) => `Offen in ${currency}`,
    pay: (account: string) => `Bitte überweisen Sie offene Beträge auf das Konto ${account} und geben Sie die Rechnungsnummer an.`,
    payments: (date: string) => `Zahlungen, die wir bis zum ${date} gebucht haben, sind berücksichtigt.`,
    information: "Diese Übersicht ist eine Auskunft. Sie ersetzt keine Rechnung und ist keine Mahnung.",
    greeting: "Mit freundlichen Grüßen",
  },
  en: {
    title: "Overview of open invoices",
    file: "Open-invoices",
    asOf: (date: string) => `As of ${date}`,
    columns: ["Document", "Date", "Due", "Amount", "Settled", "Open"],
    salutation: "Dear Sir or Madam,",
    intro: (date: string) => `as of ${date}, our records show the following unpaid invoices:`,
    overdue: "overdue",
    relatingTo: (number: string) => `relating to invoice ${number}`,
    refund: (number: string) => `Refund relating to invoice ${number}`,
    credit: "Credit from an overpayment",
    converted: "Remainder converted at the invoice exchange rate",
    directDebit: "by direct debit according to the invoice",
    paid: "already paid according to the invoice",
    total: "Total due",
    totalIn: (currency: string) => `Total due in ${currency}`,
    pay: (account: string) => `Please transfer outstanding amounts to ${account}, quoting the invoice number.`,
    payments: (date: string) => `Payments recorded up to ${date} have been taken into account.`,
    information: "This overview is for information only. It does not replace any invoice and is not a payment reminder.",
    greeting: "Kind regards",
  },
} as const;

/** Wozu die Zeile gehört und wie der Kunde sie zahlt, wenn nicht per Überweisung an uns */
function zahlhinweis(r: OffeneRechnung, language: Language): string[] {
  const l = LABELS[language];
  if (r.kind !== "rechnung") return r.zuRechnung ? [r.kind === "storno" ? l.refund(r.zuRechnung) : l.relatingTo(r.zuRechnung)] : [];
  if (r.open < 0) return [l.credit];
  if (r.paymentMethod === "lastschrift") return [l.directDebit];
  if (r.paymentMethod === "bereits_bezahlt") return [l.paid];
  if (!r.factoring) return [];
  const t = texts(language);
  const { name, iban, accountHolder: inhaber } = r.factoring;
  return [
    [`${t.payee}: ${name}`, inhaber?.trim() && inhaber.trim() !== name ? `${t.accountHolder}: ${inhaber.trim()}` : "", `IBAN ${formatIban(iban)}`]
      .filter(Boolean)
      .join(", "),
  ];
}

/** Was der Kunde zu einer Zeile wissen muss, damit er richtig zahlt oder gar nicht */
const hinweise = (r: OffeneRechnung, language: Language): string[] => [...zahlhinweis(r, language), ...(r.umgerechnet ? [LABELS[language].converted] : [])];

/** Überweist der Kunde diese Rechnung an uns? Nicht bei Lastschrift, „Bereits bezahlt“, Abtretung und Guthaben */
const anUnsZuUeberweisen = (r: OffeneRechnung) => r.kind === "rechnung" && r.open > 0 && r.paymentMethod === "ueberweisung" && !r.factoring;

/** Das Konto im Zahlungssatz; null ohne IBAN */
function konto(seller: Seller, language: Language): string | null {
  if (!seller.iban) return null;
  const inhaber = accountHolder(seller);
  const zusatz = [seller.bic ? `BIC ${seller.bic}` : "", inhaber !== seller.name ? `${texts(language).accountHolder}: ${inhaber}` : ""].filter(Boolean);
  return `IBAN ${formatIban(seller.iban)}${zusatz.length > 0 ? ` (${zusatz.join(", ")})` : ""}`;
}

/** Druckfertige Texte für templates/offene-rechnungen.typ */
export function offeneRechnungenPdfData(doc: OffeneRechnungenDocument) {
  const { language, seller, buyer, rechnungen, summen } = doc;
  const l = LABELS[language];
  const t = texts(language);
  const geld = (cents: Cents, currency: string) => texts(language, currency).money(cents);
  // Übersteigen Korrekturen die offenen Rechnungen einer Währung, schuldet der Kunde nichts
  const geschuldet = new Set(summen.filter((s) => s.offen > 0).map((s) => s.waehrung));
  const account = rechnungen.some((r) => anUnsZuUeberweisen(r) && geschuldet.has(r.currency)) ? konto(seller, language) : null;
  const datum = t.date(doc.date);
  return {
    docTitle: `${l.title} – ${buyer.name}`,
    ...authorData(seller),
    lang: language,
    title: l.title,
    reference: l.asOf(datum),
    senderLine: senderLine(seller),
    recipient: recipientLines(buyer, seller.land, t),
    meta: [{ label: t.date_, value: datum }, ...(showsCustomerNumber(doc) ? [{ label: t.customerNumber, value: buyer.kundennummer! }] : [])],
    labels: templateLabels(t),
    columns: [...l.columns],
    salutation: buyer.anrede?.trim() ? `${buyer.anrede.trim().replace(/,$/, "")},` : l.salutation,
    intro: l.intro(datum),
    rows: rechnungen.map((r) => ({
      label: `${invoiceKindTitle(t, r)} ${r.number}`,
      hints: hinweise(r, language),
      date: t.date(r.issueDate),
      due: r.kind === "rechnung" ? t.date(r.dueDate) : "–",
      overdue: r.ueberfaellig ? l.overdue : null,
      gross: geld(r.gross, r.currency),
      // Beim Storno hebt sich der nicht bezahlte Teil mit der Rechnung auf, das ist keine Zahlung
      paid: r.kind === "storno" || r.gross === r.open ? "–" : geld(r.gross - r.open, r.currency),
      open: geld(r.open, r.currency),
    })),
    totals: summen.map((s) => ({ label: summen.length > 1 || s.waehrung !== "EUR" ? l.totalIn(s.waehrung) : l.total, value: geld(s.offen, s.waehrung) })),
    notes: [...(account ? [l.pay(account)] : []), l.payments(datum), l.information],
    greeting: `${l.greeting}\n${seller.name}`,
    ...footerData(seller, t, doc),
  };
}

/** Übersicht als PDF/A-3b */
export function buildOffeneRechnungenPdf(doc: OffeneRechnungenDocument): Uint8Array {
  return renderBlattPdf("offene-rechnungen.typ", offeneRechnungenPdfData(doc), doc.date, "Übersicht offener Rechnungen", doc);
}

/** Dateiname in der Sprache des Kunden, etwa „Offene-Rechnungen-2026-12-25-Muster-GmbH.pdf“ */
export function offeneRechnungenFilename({ date, language, seller }: { date: string; language: Language; seller: Pick<Seller, "name"> }): string {
  return companyFilename(`${LABELS[language].file}-${date}`, seller.name, "pdf");
}
