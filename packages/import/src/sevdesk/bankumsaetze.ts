import { isValidIban, type Cents } from "@haben/core";
import { lexDate, lexToCents } from "../lexoffice/map.ts";
import { normalizeIban, normalizeText } from "../text.ts";
import { refId, sevNumber } from "./map.ts";
import type { SevCheckAccount, SevCheckAccountTransaction } from "./types.ts";

/*
 * Bankumsätze aus sevDesk (GET /CheckAccountTransaction) für das Archiv: alle Umsätze aller Zahlungskonten, auch die,
 * die keinem Beleg zugeordnet sind. Haben bucht sie nicht; sie belegen die Bankhistorie vor dem Wechsel (#472).
 */

/** Art des Zahlungskontos in sevDesk: Bankabruf (finAPI), PayPal, Kasse bzw. Konto ohne Abruf */
export type SevBankKontoArt = "bank" | "paypal" | "offline";

/** Status eines Umsatzes laut OpenAPI (Model_CheckAccountTransaction.status) */
export const SEV_UMSATZ_STATUS: Record<string, string> = {
  "100": "offen",
  "200": "verknüpft",
  "300": "privat",
  "350": "automatisch gebucht",
  "400": "gebucht",
};

export interface SevBankumsatz {
  /** Kennung des Umsatzes in sevDesk */
  externalId: string;
  accountId: string;
  accountName: string | null;
  /** IBAN des eigenen Kontos, normalisiert; bei Kasse und PayPal leer */
  accountIban: string | null;
  accountKind: SevBankKontoArt;
  currency: string;
  /**
   * Buchungstag bei der Bank (entryDate), Kalendertag wie geliefert. Die OpenAPI beschreibt valueDate und entryDate
   * widersprüchlich; im Echtkonto lag entryDate ein bis vier Tage nach valueDate, und Haben führt Umsätze nach Buchungstag.
   */
  date: string;
  /** Wertstellung (valueDate); sevDesk ordnet Zahlungen mit diesem Tag zu (bookingDate im Log) */
  valueDate: string | null;
  /** Gebühr des Umsatzes, etwa bei PayPal; null ohne Angabe */
  fee: Cents | null;
  amount: Cents;
  status: string;
  counterpartyName: string | null;
  /** Gegen-IBAN, nur mit gültiger Prüfziffer */
  counterpartyIban: string | null;
  purpose: string | null;
  /** Umbuchung zwischen zwei eigenen Konten: Kennung des Umsatzes auf der Gegenseite */
  transferId: string | null;
}

function text(value: string | number | null | undefined): string | null {
  const t = normalizeText(value == null ? undefined : String(value));
  return t === "" ? null : t;
}

export function sevBankKontoArt(account: SevCheckAccount | undefined): SevBankKontoArt {
  if (account?.type !== "online") return "offline";
  return account.bankServer?.toUpperCase() === "PAYPAL" ? "paypal" : "bank";
}

/**
 * Bildet die Umsätze auf Archivzeilen ab. Gelöschte (deletedAt) und solche ohne Konto oder Datum bleiben draußen; jeder
 * Umsatz kommt einmal, auch wenn sevDesk ihn doppelt liefert.
 */
export function mapSevBankumsaetze(transactions: Iterable<SevCheckAccountTransaction>, accounts: Iterable<SevCheckAccount>): SevBankumsatz[] {
  const byId = new Map([...accounts].map((a) => [String(a.id), a]));
  const seen = new Set<string>();
  const out: SevBankumsatz[] = [];
  for (const t of transactions) {
    const externalId = String(t.id);
    const accountId = refId(t.checkAccount);
    const date = lexDate(t.entryDate) ?? lexDate(t.valueDate);
    if (seen.has(externalId) || t.deletedAt || !accountId || !date) continue;
    seen.add(externalId);
    const account = byId.get(accountId);
    const counterIban = normalizeIban(t.payeePayerAcctNo == null ? undefined : String(t.payeePayerAcctNo));
    out.push({
      externalId,
      accountId,
      accountName: text(account?.name),
      accountIban: normalizeIban(account?.iban ?? undefined) ?? null,
      accountKind: sevBankKontoArt(account),
      currency: (account?.currency ?? "EUR").toUpperCase(),
      date,
      valueDate: lexDate(t.valueDate),
      fee: t.feeAmount == null || t.feeAmount === "" ? null : lexToCents(sevNumber(t.feeAmount)),
      amount: lexToCents(sevNumber(t.amount)),
      status: String(t.status ?? ""),
      counterpartyName: text(t.payeePayerName),
      counterpartyIban: counterIban && isValidIban(counterIban) ? counterIban : null,
      purpose: text(t.paymtPurpose),
      transferId: refId(t.sourceTransaction) ?? refId(t.targetTransaction),
    });
  }
  return out.sort((a, b) => a.accountId.localeCompare(b.accountId) || a.date.localeCompare(b.date) || a.externalId.localeCompare(b.externalId));
}
