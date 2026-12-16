import { describe, expect, it } from "vitest";
import { ACCOUNTS, belegZahlungPosting, ownerAccount } from "./posting.ts";

describe("Zahlung eines bar oder privat bezahlten Belegs, getrennt gebucht (#2147)", () => {
  it("privat: Verbindlichkeiten an Privateinlage, in der GmbH an das Gesellschafter-Verrechnungskonto", () => {
    expect(belegZahlungPosting(100_000, "privat", "SKR03", "einzelunternehmen")).toEqual([
      { account: ACCOUNTS.SKR03.verbindlichkeiten, debit: 100_000, credit: 0, taxCode: null },
      { account: ownerAccount("SKR03", "einzelunternehmen", "einlage"), debit: 0, credit: 100_000, taxCode: null },
    ]);
    expect(belegZahlungPosting(100_000, "privat", "SKR04", "gmbh")[1]).toEqual({
      account: ownerAccount("SKR04", "gmbh", "einlage"),
      debit: 0,
      credit: 100_000,
      taxCode: null,
    });
  });

  it("bar: Verbindlichkeiten an Kasse", () => {
    expect(belegZahlungPosting(2_500, "kasse", "SKR04", "einzelunternehmen")).toEqual([
      { account: ACCOUNTS.SKR04.verbindlichkeiten, debit: 2_500, credit: 0, taxCode: null },
      { account: ACCOUNTS.SKR04.kasse, debit: 0, credit: 2_500, taxCode: null },
    ]);
  });

  it("ohne Betrag: keine Zeilen", () => {
    expect(belegZahlungPosting(0, "kasse", "SKR03", "einzelunternehmen")).toEqual([]);
  });
});
