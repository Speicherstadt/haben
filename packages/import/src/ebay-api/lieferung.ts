import { parseEbay } from "../ebay.ts";
import { apiBetragInCent } from "../text.ts";
import { IMPORT_CONTRACT_VERSION, type ImportBatch, type ImportMovement, type MovementKind } from "../importvertrag/types.ts";
import type { ParsedTransaction } from "../types.ts";
import type { EbayTransaktion } from "./client.ts";

const ARTEN: Record<string, { art: MovementKind; text: string }> = {
  SALE: { art: "payment", text: "Bestellung" },
  REFUND: { art: "refund", text: "Rückerstattung" },
  DISPUTE: { art: "chargeback", text: "Zahlungsstreitfall" },
  NON_SALE_CHARGE: { art: "fee", text: "Sonstige Gebühr" },
  SHIPPING_LABEL: { art: "fee", text: "Versandetikett" },
  CREDIT: { art: "adjustment", text: "Gutschrift" },
  ADJUSTMENT: { art: "adjustment", text: "Korrektur" },
  TRANSFER: { art: "adjustment", text: "Transfer" },
};
const HEADER = ["Transaction creation date", "Type", "Net amount", "Payout ID", "Gross transaction amount", "Payout currency", "Order number", "Reference ID"];
const euro = (cent: number) => (cent < 0 ? "-" : "") + Math.trunc(Math.abs(cent) / 100) + "." + String(Math.abs(cent) % 100).padStart(2, "0");
const fehlendeBetraege = "Betrag oder Gebühr fehlt, hat Nachkommastellen unter einem Cent oder ist nicht in Euro.";
type Auszahlung = { payoutId: string; payoutDate?: string; payoutStatus: string; amount: { value: string; currency: string } };

/** Die Bestellnummer ist nur bei genau einer übernommenen Zahlung ein eindeutiger Bezug; Gebühren zählen nicht als zweite Zahlung. */
function verknuepfeErstattungen(movements: ImportMovement[]): void {
  const zahlungen = new Map<string, Set<string>>();
  for (const m of movements) {
    if (m.kind !== "payment" || m.component !== "main" || !m.references.orderId) continue;
    const ids = zahlungen.get(m.references.orderId) ?? new Set<string>();
    ids.add(m.sourceEventId);
    zahlungen.set(m.references.orderId, ids);
  }
  for (const m of movements) {
    if (m.kind !== "refund" || m.references.relatedEventId || !m.references.orderId) continue;
    const ids = zahlungen.get(m.references.orderId);
    if (ids?.size === 1) m.references.relatedEventId = [...ids][0];
  }
}

function zeilen(
  batch: ImportBatch,
  transactions: ParsedTransaction[],
  id: string,
  datum: string,
  typ: string,
  art: MovementKind,
  netto: number,
  brutto: number,
  orderId?: string,
  payoutId?: string,
  sourceId = id,
) {
  const statement = parseEbay([HEADER, [datum, typ, euro(netto), "", euro(brutto), "EUR", orderId ?? "", sourceId]], 0);
  for (const tx of statement.transactions) {
    const component = tx.type === "Gebühr" ? "fee" : "main";
    const key = component === "fee" ? id + "#fee" : id;
    // Der vorhandene Monatsabgleich erkennt Gebühren an diesem Präfix, auch eigenständige Shop- und Werbegebühren.
    const purpose = art === "fee" && !tx.purpose.startsWith("Gebühr") ? "Gebühr · " + tx.purpose : tx.purpose;
    transactions.push({ ...tx, purpose, type: art === "fee" ? "Gebühr" : tx.type, bankReference: key, index: transactions.length });
    batch.movements.push({
      sourceEventId: id,
      component,
      kind: art,
      bookingDate: tx.bookingDate,
      currency: "EUR",
      amount: tx.amount,
      counterpartyName: "eBay",
      purpose,
      references: { providerReference: sourceId, ...(orderId ? { orderId } : {}), ...(payoutId ? { payoutId } : {}) },
    });
  }
}

/**
 * Finanzfelder nach eBay Finances API v1, Transaction: amount ist netto, totalFeeAmount die einbehaltene Gebühr.
 * https://developer.ebay.com/api-docs/sell/finances/resources/transaction/methods/getTransactions
 * Für REFUND ist die rückvergütete Gebühr positiv. Auszahlungen kommen nur aus getPayouts, nie aus payoutId einer Zahlung.
 */
export function ebayLieferung(input: {
  transactions: EbayTransaktion[];
  payouts: Auszahlung[];
  accountId: string;
  dateFrom: string;
  dateTo: string;
  fetchedAt: string;
}) {
  const fetchId = `ebay-${input.dateFrom}-${input.dateTo}-${input.fetchedAt}`;
  const batch: ImportBatch = {
    contractVersion: IMPORT_CONTRACT_VERSION,
    provider: "ebay",
    externalAccountId: input.accountId,
    idempotencyKey: fetchId,
    fetchedAt: input.fetchedAt,
    coverage: { from: input.dateFrom, to: input.dateTo },
    part: { fetchId, index: 0, last: true },
    movements: [],
    balances: [],
    unsupported: [],
  };
  const transactions: ParsedTransaction[] = [];

  for (const tx of input.transactions) {
    const id = tx.transactionType + ":" + tx.transactionId;
    const day = tx.transactionDate.slice(0, 10);
    if (day < input.dateFrom || day > input.dateTo) throw new Error("eBay liefert einen Umsatz außerhalb des angeforderten Zeitraums.");
    const art = ARTEN[tx.transactionType];
    if (!art) {
      batch.unsupported.push({ sourceEventId: id, bookingDate: day, reason: "Unbekannte eBay-Umsatzart: " + tx.transactionType });
      continue;
    }
    if (
      (tx.transactionStatus && !["PAYOUT", "FUNDS_AVAILABLE_FOR_PAYOUT", "COMPLETED"].includes(tx.transactionStatus)) ||
      (tx.transactionType === "SALE" && !tx.transactionStatus)
    ) {
      const reason =
        tx.transactionStatus === "FUNDS_ON_HOLD"
          ? "eBay hält diese Zahlung noch zurück. Haben prüft sie beim nächsten Abruf erneut."
          : `eBay hat diesen Umsatz noch nicht freigegeben (Status: ${tx.transactionStatus ?? "fehlt"}). Haben prüft ihn beim nächsten Abruf erneut.`;
      batch.unsupported.push({ sourceEventId: id, bookingDate: day, reason });
      continue;
    }
    const betrag = apiBetragInCent(tx.amount.value);
    const gebuehr = tx.totalFeeAmount ? apiBetragInCent(tx.totalFeeAmount.value) : 0;
    if (
      betrag === null ||
      betrag < 0 ||
      gebuehr === null ||
      gebuehr < 0 ||
      !Number.isSafeInteger(betrag + gebuehr) ||
      tx.amount.currency !== "EUR" ||
      (tx.totalFeeAmount && tx.totalFeeAmount.currency !== "EUR")
    ) {
      batch.unsupported.push({ sourceEventId: id, bookingDate: day, reason: fehlendeBetraege });
      continue;
    }
    const vorzeichen = tx.bookingEntry === "CREDIT" ? 1 : -1;
    const netto = vorzeichen * betrag;
    const brutto = vorzeichen * (betrag + gebuehr);
    zeilen(batch, transactions, id, day, art.text, art.art, netto, brutto, tx.orderId, tx.payoutId, tx.transactionId);
  }
  for (const payout of input.payouts) {
    const day = payout.payoutDate?.slice(0, 10);
    if (!day) {
      batch.unsupported.push({ sourceEventId: "PAYOUT:" + payout.payoutId, reason: "eBay-Auszahlung ohne Buchungsdatum: " + payout.payoutStatus });
      continue;
    }
    if (day < input.dateFrom || day > input.dateTo) throw new Error("eBay liefert eine Auszahlung außerhalb des angeforderten Zeitraums.");
    const betrag = apiBetragInCent(payout.amount.value);
    if (payout.payoutStatus === "SUCCEEDED" && betrag !== null && betrag >= 0 && payout.amount.currency === "EUR") {
      zeilen(batch, transactions, "PAYOUT:" + payout.payoutId, day, "Auszahlung", "payout", -betrag, -betrag, undefined, payout.payoutId, payout.payoutId);
    } else {
      batch.unsupported.push({
        sourceEventId: "PAYOUT:" + payout.payoutId,
        bookingDate: day,
        reason: "Auszahlung nicht abgeschlossen oder nicht in Euro: " + payout.payoutStatus,
      });
    }
  }
  verknuepfeErstattungen(batch.movements);
  return {
    batch,
    statement: { format: "ebay-api" as const, currency: "EUR", periodFrom: input.dateFrom, periodTo: input.dateTo, transactions, warnings: [] as string[] },
    eventOf: (tx: { bankReference?: string }) => tx.bankReference,
  };
}
