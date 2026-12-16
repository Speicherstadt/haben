import { describe, expect, it } from "vitest";
import { externalJournalSchema } from "./external-schema.ts";

describe("externalJournalSchema", () => {
  // #1934: Eine Bauleistung im Inland nach § 13b als Leistungsempfänger trägt den Steuerschlüssel RC13bInland
  it("nimmt den Steuerschlüssel RC13bInland an", () => {
    const eintrag = {
      kind: "journal",
      externalId: "bau-1",
      date: "2026-10-07",
      description: "Montagebau, § 13b Abs. 2 Nr. 4 UStG",
      lines: [
        { account: "3100", debit: 50_000, credit: 0, taxCode: "RC13bInland" },
        { account: "1577", debit: 9_500, credit: 0, taxCode: "VSt13b" },
        { account: "1787", debit: 0, credit: 9_500, taxCode: "RC13bInland" },
        { account: "1200", debit: 0, credit: 50_000, taxCode: null },
      ],
    };
    expect(externalJournalSchema.parse(eintrag).lines.map((l) => l.taxCode)).toEqual(["RC13bInland", "VSt13b", "RC13bInland", null]);
  });
});
