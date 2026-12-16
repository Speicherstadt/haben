import type { ParsedStatement } from "@haben/import";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/index.ts", () => ({ schema: {} }));

import { dateiVorAbruf } from "./datei-stichtag.ts";

function auszug(over: Partial<ParsedStatement> = {}): ParsedStatement {
  return {
    format: "dkb-csv",
    currency: "EUR",
    periodFrom: "2026-09-20",
    periodTo: "2026-10-05",
    openingBalance: 8000,
    closingBalance: 7000,
    statedBalance: { date: "2026-10-05", amount: 7000 },
    transactions: [
      {
        index: 0,
        bookingDate: "2026-09-25",
        amount: -1000,
        currency: "EUR",
        counterpartyName: "Telekom",
        purpose: "September",
      },
    ],
    warnings: [],
    ...over,
  };
}

describe("dateiVorAbruf", () => {
  it("kappt Zeitraum und Endsaldo ab dem Stichtag auch ohne Buchungen ab dem Stichtag", () => {
    const gekuerzt = dateiVorAbruf(auszug(), "2026-10-01");
    expect(gekuerzt).not.toBeNull();
    expect(gekuerzt!.abrufAusgelassen).toBeUndefined();
    expect(gekuerzt!.statement).toMatchObject({
      periodFrom: "2026-09-20",
      periodTo: "2026-09-30",
      openingBalance: 8000,
      closingBalance: undefined,
      statedBalance: undefined,
    });
    expect(gekuerzt!.statement.transactions).toHaveLength(1);
  });

  it("streicht einen angegebenen Kontostand ab dem Stichtag auch bei früherem Auszugsende", () => {
    const gekuerzt = dateiVorAbruf(auszug({ periodTo: "2026-09-28", statedBalance: { date: "2026-10-02", amount: 7000 } }), "2026-10-01");
    expect(gekuerzt).not.toBeNull();
    expect(gekuerzt!.statement.periodTo).toBe("2026-09-28");
    expect(gekuerzt!.statement.closingBalance).toBeUndefined();
    expect(gekuerzt!.statement.statedBalance).toBeUndefined();
  });

  it("lässt einen Auszug ganz vor dem Stichtag unverändert", () => {
    expect(dateiVorAbruf(auszug({ periodTo: "2026-09-30", statedBalance: { date: "2026-09-30", amount: 7000 } }), "2026-10-01")).toBeNull();
  });
});
