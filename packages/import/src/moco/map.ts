import type { Cents } from "@haben/core";
import { type ImportedPayments, type LegacyVoucher, lexDate, lexToBasisPoints, lexToCents } from "../lexoffice/map.ts";
import type { MocoCompany, MocoInvoice, MocoInvoicePayment, MocoOffer, MocoPerson } from "./types.ts";

/*
 * Reine Abbildungen der MOCO-Antworten auf dieselben Strukturen wie beim Lexoffice-, sevDesk- und FastBill-Import, damit
 * Archiv, Abgleich, offene Posten und Jahresexport alle Quellen gleich behandeln. Die Kennung eines Belegs ist
 * "moco/<art>/<id>" (moco/invoice/123, moco/offer/45), über alle Quellen eindeutig.
 *
 * Grundlage: die API-Doku (https://everii-group.github.io/mocoapp-api-docs/sections/invoices.html, companies.html,
 * offers.html) und die Fälle eines echten Kontos (Dezember 2026): Ein Storno ist eine eigene Rechnung mit negativem Betrag
 * (reversal, reversed_invoice_id), Stornorechnung und stornierte Rechnung stehen beide auf „ignored“. Auf „ignored“ stehen
 * auch ausgebuchte Rechnungen ohne Storno, teils mit Teilzahlung.
 */

const text = (value: string | number | null | undefined) => (value == null ? "" : String(value).trim());

const idOrNull = (value: string | number | null | undefined) => (value == null || text(value) === "" ? null : text(value));

/** Text oder Zahl → Cent; Leeres und Unlesbares ist 0 */
export function mocoCents(value: string | number | null | undefined): Cents {
  if (value == null || value === "") return 0;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  return Number.isFinite(n) ? lexToCents(n) : 0;
}

// ------------------------------------------------------------ Kontakte

export interface MocoImportedContact {
  mocoId: string;
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
  kundennummer: string | null;
  adresszusatz: string;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  email: string;
  telefon: string;
  ustId: string;
  archived: boolean;
}

/** Postleitzahl und Ort, auch „D-33154 Salzkotten“ */
const PLZ_ORT = /^(?:[A-Z]{1,2}-)?(\d{4,5})\s+(.+)$/;
/** Landesnamen am Ende der Adresse; das Land steht schon in country_code */
const COUNTRY_LINES = new Set(["deutschland", "germany", "österreich", "austria", "schweiz", "switzerland"]);

/**
 * Zerlegt die Adresse, die MOCO als einen Text führt: erste Zeile der Name (fällt weg, wenn er dem Firmennamen gleicht),
 * letzte Zeile Postleitzahl und Ort, die davor die Straße, alles dazwischen Adresszusatz. Was sich so nicht sicher
 * zuordnen lässt, bleibt ganz als Adresszusatz stehen, statt in falschen Feldern zu landen.
 */
export function splitMocoAddress(address: string, name: string): Pick<MocoImportedContact, "adresszusatz" | "strasse" | "plz" | "ort"> {
  const lines = address
    .split(/\r?\n|\s\|\s/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines[0]?.toLowerCase() === name.trim().toLowerCase()) lines.shift();
  if (lines.length > 0 && COUNTRY_LINES.has(lines.at(-1)!.toLowerCase())) lines.pop();
  const last = PLZ_ORT.exec(lines.at(-1) ?? "");
  if (!last || lines.length < 2) return { adresszusatz: lines.join(", "), strasse: "", plz: "", ort: "" };
  return { adresszusatz: lines.slice(0, -2).join(", "), strasse: lines.at(-2)!, plz: last[1]!, ort: last[2]!.trim() };
}

export function mapMocoCompany(c: MocoCompany): MocoImportedContact {
  const id = text(c.id);
  const name = text(c.name) || `Firma ${id}`;
  const type = text(c.type).toLowerCase();
  return {
    mocoId: id,
    name,
    // Eine „organization“ ist weder Kunde noch Lieferant; sie kommt wie bei Lexoffice ohne Rolle als Kunde
    isCustomer: type !== "supplier",
    isSupplier: type === "supplier",
    kundennummer: type === "supplier" ? null : text(c.identifier) || null,
    ...splitMocoAddress(text(c.address), name),
    land: text(c.country_code).toUpperCase() || "DE",
    email: text(c.email),
    telefon: text(c.phone),
    ustId: text(c.vat_identifier),
    archived: c.active === false || Boolean(c.archived_on),
  };
}

export interface MocoContactPersonMapped {
  /** id der Firma in MOCO */
  companyId: string;
  name: string;
  email: string;
  telefon: string;
  funktion: string;
}

/** Ansprechpartner; null ohne Firma oder ohne Namen */
export function mapMocoPerson(p: MocoPerson): MocoContactPersonMapped | null {
  const companyId = idOrNull(p.company?.id);
  const name = [p.firstname, p.lastname].map(text).filter(Boolean).join(" ");
  if (!companyId || !name) return null;
  return { companyId, name, email: text(p.work_email), telefon: text(p.work_phone) || text(p.mobile_phone), funktion: text(p.job_position) };
}

// ------------------------------------------------------------ Rechnungen

/** Entwürfe sind keine Belege; ohne Nummer ist eine Rechnung nicht ausgestellt */
export function isMocoInvoiceImportable(i: MocoInvoice): boolean {
  return text(i.status).toLowerCase() !== "draft" && text(i.identifier) !== "";
}

/** Status einer ausgebuchten Rechnung ohne Storno: offener Rest als Forderungsverlust ausgeglichen */
export const MOCO_WRITTEN_OFF = "ausgebucht";

/** Zahlungen an einem Storno: sichtbar, aber kein Entgelt (wie bei FastBill) */
const VOIDED_PAYMENT = "storniert";

export interface MocoMappedVoucher {
  voucher: LegacyVoucher;
  payment: ImportedPayments;
}

/**
 * Rechnung oder Stornorechnung. `payments` sind die Zahlungen aus /invoices/payments zu dieser Rechnung.
 *
 * - Storno (reversal) und stornierte Rechnung (reversed): ausgeglichen, ohne dass Geld floss; Zahlungen bleiben als
 *   „storniert“ sichtbar, damit eine Erstattung nicht verschwiegen wird.
 * - „ignored“ ohne Storno ist ausgebucht: gezahlte Beträge zählen, der Rest ist Forderungsverlust zum Rechnungsdatum. Den Tag
 *   des Ausbuchens nennt die API nicht; updated_at ist nur die letzte Änderung. Liegt sie nach dem Stichtag, meldet
 *   mocoWriteOffUnclear (apps/web, archiv/moco-abgleich.ts) den offenen Posten als unklar, statt still zurückzudatieren.
 * - Sonst ergibt die Summe der Zahlungen, was offen ist. Eine Überzahlung bleibt als Zahlung stehen; der Abgleich je Jahr
 *   nennt sie.
 */
export function mapMocoInvoice(i: MocoInvoice, payments: readonly MocoInvoicePayment[] = []): MocoMappedVoucher {
  const id = text(i.id);
  const date = lexDate(i.date);
  if (!date) throw new Error(`MOCO-Rechnung ${text(i.identifier) || id} hat kein Rechnungsdatum`);
  const status = text(i.status).toLowerCase();
  const gross = mocoCents(i.gross_total);
  const net = mocoCents(i.net_total);
  const tax = gross - net;
  const reversal = i.reversal === true;
  const credit = reversal || gross < 0;
  const voided = reversal || i.reversed === true;
  const writtenOff = !voided && status === "ignored";

  const sign = Math.sign(gross) || 1;
  const items = payments
    .flatMap((p) => {
      const day = lexDate(p.date);
      const amount = Math.abs(mocoCents(p.paid_total));
      return day && amount > 0 ? [{ type: "payment", date: day, amount: sign * amount + 0, account: null }] : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const paid = items.reduce((s, p) => s + Math.abs(p.amount), 0);
  const lastPayment = items.at(-1)?.date ?? null;

  let payment: ImportedPayments;
  if (voided) payment = { status: "balanced", openAmount: 0, paidDate: null, items: items.map((p) => ({ ...p, type: VOIDED_PAYMENT })) };
  else if (writtenOff) {
    const rest = Math.max(0, Math.abs(gross) - paid);
    const writeOff = rest > 0 ? [{ type: "irrecoverableReceivable", date, amount: sign * rest + 0, account: null }] : [];
    payment = { status: "balanced", openAmount: 0, paidDate: null, items: [...items, ...writeOff] };
  } else {
    const open = Math.max(0, Math.abs(gross) - paid);
    payment =
      open === 0 && gross !== 0
        ? { status: "balanced", openAmount: 0, paidDate: lastPayment, items }
        : { status: paid > 0 ? "partlyPaid" : "open", openAmount: sign * open + 0, paidDate: null, items };
  }

  return {
    voucher: {
      lexofficeId: `moco/invoice/${id}`,
      type: credit ? "creditnote" : "invoice",
      direction: "einnahme",
      number: text(i.identifier),
      date,
      dueDate: credit ? null : lexDate(i.due_date),
      serviceFrom: lexDate(i.service_period_from),
      serviceTo: lexDate(i.service_period_to) ?? lexDate(i.service_period_from),
      status: voided ? "voided" : writtenOff ? MOCO_WRITTEN_OFF : payment.status === "balanced" ? "paid" : status || "open",
      contactLexofficeId: idOrNull(i.customer_id),
      contactName: text(i.recipient_address).split(/\r?\n/)[0]!.trim(),
      currency: text(i.currency).toUpperCase() || "EUR",
      net,
      tax,
      gross,
      taxes: [{ rate: lexToBasisPoints(Number(i.tax ?? 0) || 0), net, tax }],
      categories: [],
      fileIds: [],
      remark: text(i.title),
    },
    payment,
  };
}

/** Überzahlt: Die Zahlungen übersteigen den Betrag einer nicht stornierten Rechnung */
export function isMocoOverpaid(gross: Cents, payment: ImportedPayments): boolean {
  const paid = payment.items.filter((p) => p.type === "payment").reduce((s, p) => s + Math.abs(p.amount), 0);
  return paid > Math.abs(gross);
}

// ------------------------------------------------------------ Angebote

export interface MocoMappedOffer {
  externalId: string;
  kind: "AN";
  number: string;
  date: string;
  status: string;
  /** id der Firma in MOCO; null bei Angeboten an Interessenten ohne Firma */
  companyId: string | null;
  contactName: string;
  currency: string;
  net: Cents;
  tax: Cents;
  gross: Cents;
  raw: Record<string, unknown>;
}

/** Angebot als Auftragsdokument; null ohne Datum */
export function mapMocoOffer(o: MocoOffer): MocoMappedOffer | null {
  const date = lexDate(o.date);
  if (!date) return null;
  const id = text(o.id);
  const gross = mocoCents(o.gross_total);
  const net = mocoCents(o.net_total);
  return {
    externalId: `moco/offer/${id}`,
    kind: "AN",
    number: text(o.identifier) || `Angebot ${id}`,
    date,
    status: text(o.status).toLowerCase() || "created",
    companyId: idOrNull(o.company?.id),
    contactName: text(o.company?.name) || text(o.recipient_address).split(/\r?\n/)[0]!.trim(),
    currency: text(o.currency).toUpperCase() || "EUR",
    net,
    tax: gross - net,
    gross,
    raw: { ...o },
  };
}
