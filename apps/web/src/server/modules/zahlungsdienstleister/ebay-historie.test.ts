import { afterEach, describe, expect, it, vi } from "vitest";
import { ebayClient, type EbayZugang } from "@haben/import";
import { ebayAdapter, setEbayClientFactory } from "./ebay.ts";

vi.mock("../../env.ts", () => ({ env: () => ({}) }));
afterEach(() => setEbayClientFactory(ebayClient));

describe("eBay-Historienabruf", () => {
  it("holt alle Teilfenster lückenlos und liefert auch die letzte historische Bewegung", async () => {
    const transaktionen = vi.fn(async (_zugang: EbayZugang, von: string, _bis: string) => [
      {
        transactionId: von,
        transactionType: "SALE",
        transactionDate: `${von}T12:00:00Z`,
        transactionStatus: "PAYOUT",
        bookingEntry: "CREDIT" as const,
        amount: { value: "12.34", currency: "EUR" },
      },
    ]);
    const auszahlungen = vi.fn(async () => []);
    setEbayClientFactory((options) => ({ ...ebayClient(options), transaktionen, auszahlungen }));
    const result = await ebayAdapter.holen(
      {} as EbayZugang,
      { sandbox: true },
      {
        dateFrom: "2026-01-15",
        dateTo: "2026-03-20",
        accountId: "historisches-konto",
        now: new Date("2026-03-20T14:00:00Z"),
      },
    );
    const fenster = transaktionen.mock.calls.map(([, von, bis]) => [von, bis]);
    expect(fenster).toEqual([
      ["2026-01-15", "2026-02-14"],
      ["2026-02-15", "2026-03-17"],
      ["2026-03-18", "2026-03-20"],
    ]);
    expect(auszahlungen.mock.calls).toEqual(transaktionen.mock.calls);
    expect(result.input.batch.movements.map((m) => [m.sourceEventId, m.amount])).toEqual([
      ["SALE:2026-01-15", 1234],
      ["SALE:2026-02-15", 1234],
      ["SALE:2026-03-18", 1234],
    ]);
  });
});
