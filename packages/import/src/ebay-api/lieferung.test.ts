import { describe, expect, it } from "vitest";
import { ebayTransaktionSchema, type EbayTransaktion } from "./client.ts";
import { ebayLieferung } from "./lieferung.ts";
import { validateBatch } from "../importvertrag/pruefen.ts";

const now = "2026-12-03T12:00:00Z";
export const verkauf: EbayTransaktion = {
  transactionId: "123",
  transactionType: "SALE",
  transactionDate: now,
  transactionStatus: "PAYOUT",
  bookingEntry: "CREDIT",
  amount: { value: "39.93", currency: "EUR" },
  totalFeeAmount: { value: "10.06", currency: "EUR" },
  orderId: "12-34567-89012",
};
const input = { accountId: "haendler", dateFrom: "2026-12-03", dateTo: "2026-12-03", fetchedAt: now, payouts: [] };
describe("eBay-Finanzlieferung", () => {
  it("hält Fremdwährungszahlungen und -auszahlungen nach dem Importvertrag offen", () => {
    const result = ebayLieferung({
      ...input,
      transactions: [{ ...verkauf, amount: { value: "10.00", currency: "USD" } }],
      payouts: [{ payoutId: "usd", payoutDate: now, payoutStatus: "SUCCEEDED", amount: { value: "10.00", currency: "USD" } }],
    });
    const checked = validateBatch(result.batch, { provider: "ebay", externalAccountId: input.accountId, accountKind: "psp" });
    expect(checked.ok && checked.blocking).toBe(2);
    expect(checked.ok && checked.openFrom).toBe(input.dateFrom);
  });
  it("zerlegt Netto in Brutto und Gebühr und verknüpft beide Komponenten mit dem Importvertrag", () => {
    const result = ebayLieferung({ ...input, transactions: [verkauf] });
    expect(result.batch.movements.map((m) => [m.sourceEventId, m.component, m.amount])).toEqual([
      ["SALE:123", "main", 4999],
      ["SALE:123", "fee", -1006],
    ]);
    expect(result.statement.transactions.map((t) => t.amount)).toEqual([4999, -1006]);
    expect(result.statement.transactions.map(result.eventOf)).toEqual(["SALE:123", "SALE:123#fee"]);
  });
  it("erhält Teilerstattung und rückvergütete Gebühr mit ihrem Vorzeichen", () => {
    const tx = {
      ...verkauf,
      transactionType: "REFUND",
      bookingEntry: "DEBIT" as const,
      amount: { value: "7.39", currency: "EUR" },
      totalFeeAmount: { value: "1.60", currency: "EUR" },
    };
    const result = ebayLieferung({ ...input, transactions: [tx] });
    expect(result.batch.movements.map((m) => [m.kind, m.amount])).toEqual([
      ["refund", -899],
      ["refund", 160],
    ]);
  });
  it("übernimmt Gebühren, Rückbelastungen und Auszahlungen einzeln", () => {
    const transactions = ["NON_SALE_CHARGE", "DISPUTE"].map((transactionType) => ({
      ...verkauf,
      transactionType,
      totalFeeAmount: undefined,
      bookingEntry: "DEBIT" as const,
    }));
    const result = ebayLieferung({
      ...input,
      transactions,
      payouts: [{ payoutId: "auszahlung", payoutStatus: "SUCCEEDED", payoutDate: now, amount: { value: "20.00", currency: "EUR" } }],
    });
    expect(result.batch.movements.map((m) => [m.kind, m.amount])).toEqual([
      ["fee", -3993],
      ["chargeback", -3993],
      ["payout", -2000],
    ]);
  });
  it("macht eigenständige Gebühren für den bestehenden Monatsabgleich erkennbar", () => {
    const tx = { ...verkauf, transactionType: "NON_SALE_CHARGE", totalFeeAmount: undefined, bookingEntry: "DEBIT" as const };
    const result = ebayLieferung({ ...input, transactions: [tx] });
    expect(result.statement.transactions[0]).toMatchObject({ type: "Gebühr", purpose: expect.stringMatching(/^Gebühr/), amount: -3993 });
    expect(result.batch.movements[0]).toMatchObject({ component: "main", kind: "fee", purpose: result.statement.transactions[0]!.purpose });
  });
  it.each([
    { ...verkauf, transactionStatus: "FUNDS_ON_HOLD" },
    { ...verkauf, transactionType: "UNBEKANNT" },
    { ...verkauf, amount: { value: "1.234", currency: "EUR" } },
    { ...verkauf, amount: { value: "1.00", currency: "USD" } },
  ])("meldet nicht unterstützte Bewegungen, ohne sie zu buchen", (tx) => {
    const result = ebayLieferung({ ...input, transactions: [tx] });
    expect(result.batch.movements).toEqual([]);
    expect(result.batch.unsupported).toHaveLength(1);
  });
  it("verwirft Käuferdaten und Freitexte, bevor eine Lieferung entsteht", () => {
    const parsed = ebayTransaktionSchema.parse({ ...verkauf, buyer: { username: "privat" }, transactionMemo: "Privatperson" });
    expect(JSON.stringify(ebayLieferung({ ...input, transactions: [parsed] }))).not.toMatch(/privat|Privatperson/);
  });

  it("verknüpft eine Erstattung über die eindeutige Bestellung mit der Zahlung, unabhängig von der Reihenfolge", () => {
    const refund = { ...verkauf, transactionId: "erstattung", transactionType: "REFUND", bookingEntry: "DEBIT" as const };
    const result = ebayLieferung({ ...input, transactions: [refund, verkauf] });
    expect(result.batch.movements.filter((m) => m.kind === "refund").map((m) => m.references.relatedEventId)).toEqual(["SALE:123", "SALE:123"]);
    const checked = validateBatch(result.batch, { provider: "ebay", externalAccountId: input.accountId, accountKind: "psp" });
    expect(checked.ok && checked.hints).toEqual([]);
  });

  it.each(["fehlend", "mehrdeutig", "zurückgehalten"])("errät bei %s nicht die ursprüngliche Zahlung", (fall) => {
    const refund = { ...verkauf, transactionId: "erstattung", transactionType: "REFUND", bookingEntry: "DEBIT" as const };
    const sales =
      fall === "fehlend"
        ? []
        : fall === "mehrdeutig"
          ? [verkauf, { ...verkauf, transactionId: "zweite-zahlung" }]
          : [{ ...verkauf, transactionStatus: "FUNDS_ON_HOLD" }];
    const result = ebayLieferung({ ...input, transactions: [refund, ...sales] });
    expect(result.batch.movements.filter((m) => m.kind === "refund").every((m) => !m.references.relatedEventId)).toBe(true);
    const checked = validateBatch(result.batch, { provider: "ebay", externalAccountId: input.accountId, accountKind: "psp" });
    expect(checked.ok && checked.hints).toHaveLength(1);
  });

  it("erklärt zurückgehaltene Zahlungen und hält ihren Tag für den nächsten Abruf offen", () => {
    const result = ebayLieferung({ ...input, transactions: [{ ...verkauf, transactionStatus: "FUNDS_ON_HOLD" }] });
    const checked = validateBatch(result.batch, { provider: "ebay", externalAccountId: input.accountId, accountKind: "psp" });
    expect(result.batch.unsupported[0]!.reason).toContain("zurück");
    expect(result.batch.unsupported[0]!.reason).toContain("erneut");
    expect(checked.ok && checked.openFrom).toBe("2026-12-03");
    expect(result.batch.movements).toEqual([]);
  });
});
