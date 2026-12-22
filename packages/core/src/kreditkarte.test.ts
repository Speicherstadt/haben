import { describe, expect, it } from "vitest";
import { geldkonto } from "./bank-sachkonto.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import { postenForSaldo } from "./hgb.ts";
import { kontoImKontenrahmen } from "./kontenrahmen-wechsel.ts";
import { ACCOUNT_NAMES, ACCOUNTS, EXPENSE_CATEGORIES } from "./kontenplan.ts";
import { manualPostingIssues } from "./manual.ts";
import { ownAccountNumberReserved } from "./own-accounts.ts";
import { ACCOUNT_PURPOSES } from "./matching-direkt.ts";

/*
 * Firmenkreditkarte (#2615): Geldkonto ist das eigene Verrechnungskonto (SKR03 1361–1369, SKR04 1461–1469) oder die
 * Kreditkartenabrechnung. DATEV-Kontenrahmen 2026, Art.-Nr. 11174 S. 10 (SKR03 1730) und 11175 S. 12 (SKR04 3610).
 */

const RAHMEN = [
  ["SKR03", "1730", "1363"],
  ["SKR04", "3610", "1463"],
] as const;

const line = (account: string, debit: number, credit: number) => ({ account, debit, credit });

describe.each(RAHMEN)("Kreditkarte (%s)", (kr, abrechnung, verrechnung) => {
  it("kennt Zweck und Konto Kreditkartenabrechnung", () => {
    expect(ACCOUNT_PURPOSES.kreditkarte).toContain("Kreditkarte");
    expect(ACCOUNTS[kr].kreditkartenabrechnung).toBe(abrechnung);
    expect(ACCOUNT_NAMES[kr][abrechnung]).toBe("Kreditkartenabrechnung");
  });

  it("bucht auf die Kreditkartenabrechnung oder das eigene Verrechnungskonto", () => {
    expect(geldkonto(kr, { ledgerIndex: null, bankLedgerIndex: null, cardClearingAccount: true })).toBe(abrechnung);
    expect(geldkonto(kr, { ledgerIndex: 3, bankLedgerIndex: null, cardClearingAccount: false })).toBe(verrechnung);
  });

  it("weist eine Schuld als Verbindlichkeit und ein Guthaben als Forderung aus", () => {
    for (const konto of [abrechnung, verrechnung]) {
      expect(postenForSaldo(kr, konto, -50_00)).toBe("passiva.C");
      expect(postenForSaldo(kr, konto, 50_00)).toBe("aktiva.B");
    }
  });

  it("steht in der E-Bilanz auf der Seite des Saldos", () => {
    expect(ebilanzPosition(kr, abrechnung, -50_00)).toMatch(/^bs\.eqLiab\.liab/);
    expect(ebilanzPosition(kr, abrechnung, 50_00)).toMatch(/^bs\.ass\.currAss/);
  });

  it("sperrt die Kreditkartenabrechnung nur dann für manuelle Buchungen, wenn eine Karte darauf bucht", () => {
    const lines = [line(abrechnung, 10_00, 0), line(EXPENSE_CATEGORIES.buero[kr], 0, 10_00)];
    expect(manualPostingIssues(lines, kr, "gmbh", "umbuchung", "bilanz")).toEqual([]);
    expect(manualPostingIssues(lines, kr, "gmbh", "umbuchung", "bilanz", true)).toEqual([
      `Zeile 1: Konto ${abrechnung} führt das Nebenbuch Bank (Kreditkarte)`,
    ]);
    // Die Eröffnung übernimmt den Stand der Karte
    expect(manualPostingIssues([line(abrechnung, 0, 10_00), line(ACCOUNTS[kr].saldenvortrag, 10_00, 0)], kr, "gmbh", "eroeffnung", "bilanz", true)).toEqual([]);
  });

  it("ist als eigenes Sachkonto gesperrt", () => {
    expect(ownAccountNumberReserved(kr, abrechnung, null)).toBe(true);
  });
});

it("wechselt beim Kontenrahmen zwischen 1730 und 3610", () => {
  expect(kontoImKontenrahmen("SKR03", "SKR04", "1730")).toBe("3610");
  expect(kontoImKontenrahmen("SKR04", "SKR03", "3610")).toBe("1730");
});
