import {
  ACCOUNTS,
  ERTRAG_ELTERN,
  ertragNummern,
  type ErtragEltern,
  type InvoiceRevenuePosition,
  invoicePosting,
  totalsFromTaxes,
  type Kontenrahmen,
  kategoriePosting,
} from "@haben/core";
import { describe, expect, it } from "vitest";
import { datevAutomatik, datevOhneSteuer } from "./datev-automatikkonten.ts";
import { splitEntry, type DatevExportEntry } from "./datev-export.ts";

/* Eigene Erlöskonten (#1281) im DATEV-Stapel: DATEV rechnet darauf dieselbe Steuer wie auf dem Elternkonto. */

const KR: Kontenrahmen[] = ["SKR03", "SKR04"];
const entry = (lines: DatevExportEntry["lines"], mehr: Partial<DatevExportEntry> = {}): DatevExportEntry => ({
  date: "2026-07-01",
  description: "Rechnung 2026-001",
  voucher: "2026-001",
  locked: true,
  lines,
  ...mehr,
});

describe.each(KR)("Nummern und Steuerautomatik (%s)", (kr) => {
  it.each(Object.keys(ERTRAG_ELTERN) as ErtragEltern[])("%s: eine Automatik hat höchstens den Satz des Elternkontos", (eltern) => {
    const erwartet = datevAutomatik(kr, ERTRAG_ELTERN[eltern][kr]);
    for (const nummer of ertragNummern(kr, eltern)) {
      expect([null, erwartet], nummer).toContainEqual(datevAutomatik(kr, nummer));
      expect(datevOhneSteuer(kr, nummer), nummer).toBe(false);
    }
  });
});

describe.each(KR)("Stapel (%s)", (kr) => {
  const a = ACCOUNTS[kr];
  const totals = totalsFromTaxes([{ rate: 1900, base: 150_00, tax: 28_50 }]);
  const position = (net: number, konto?: string): InvoiceRevenuePosition => ({ taxRate: 1900, net, ...(konto ? { konto } : {}) });
  const automatik = kr === "SKR03" ? "8410" : "4410";
  const ohne = kr === "SKR03" ? "8050" : "4050";

  it.each([
    ["mit Automatik", automatik, "40"],
    ["ohne Automatik", ohne, ""],
  ])("Rechnung auf ein Konto %s: eigener Satz mit der eigenen Nummer", (_, konto, buKey) => {
    const lines = invoicePosting(totals, kr, "soll", "regulaer", false, [position(100_00), position(50_00, konto)]);
    expect(splitEntry(entry(lines), kr).map((r) => [r.account, r.contraAccount, r.amount, r.buKey])).toEqual([
      [a.forderungen, a.erloese[1900], 100_00, "40"],
      [a.forderungen, konto, 50_00, buKey],
      [a.forderungen, a.ust[1900], 28_50, ""],
    ]);
  });

  it("nimmt eine negative Position auf einem eigenen Konto", () => {
    const lines = invoicePosting(totals, kr, "soll", "regulaer", false, [position(200_00), position(-50_00, automatik)]);
    const saldo = new Map<string, number>();
    for (const r of splitEntry(entry(lines), kr)) {
      saldo.set(r.account, (saldo.get(r.account) ?? 0) + r.amount);
      saldo.set(r.contraAccount, (saldo.get(r.contraAccount) ?? 0) - r.amount);
    }
    expect(Object.fromEntries(saldo)).toEqual({ [a.forderungen]: 178_50, [a.erloese[1900]]: -200_00, [automatik]: 50_00, [a.ust[1900]]: -28_50 });
  });

  it.each([
    [1900, 119_00, "3"],
    [700, 107_00, "2"],
  ])("Sonstiger betrieblicher Ertrag mit %i Basispunkten: Bruttozeile mit Steuerschlüssel auf der eigenen Nummer", (steuersatz, betrag, buKey) => {
    const account = ertragNummern(kr, "sonstigeErtraege")[0]!;
    const ownAccount = { id: "1", account, name: "Provisionen", parentCategory: "sonstigeErtraege" };
    const buchen = (vorzeichen: 1 | -1) =>
      splitEntry(entry(kategoriePosting({ kategorie: "sonstigeErtraege", steuersatz, ownAccount }, vorzeichen * betrag, kr), { sonstigerErtrag: true }), kr);
    expect(buchen(1)).toMatchObject([{ account: a.bank, contraAccount: account, amount: betrag, side: "S", buKey }]);
    expect(buchen(-1)).toMatchObject([{ account: a.bank, contraAccount: account, amount: betrag, side: "H", buKey }]);
  });
});
