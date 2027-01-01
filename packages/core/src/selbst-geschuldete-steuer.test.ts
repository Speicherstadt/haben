import { describe, expect, it } from "vitest";
import { documentSplitPosting } from "./document-split.ts";
import type { InvoiceTotals } from "./invoice.ts";
import { euerAusZeilen, leereEuerAusJournal } from "./journal-euer.ts";
import { zahlungsAnteil } from "./journal-euer-zahlung.ts";
import { ACCOUNTS } from "./posting.ts";
import { schuldetSelbst, selbstGeschuldeteUstKonten, ustErklaerungGeschuldet } from "./selbst-geschuldete-steuer.ts";

describe.each(["SKR03", "SKR04"] as const)("§ 13b, Leistung noch nicht ausgeführt: Teilzahlung (%s)", (kr) => {
  // Bis zur Freigabe steht die Steuer auf 1725/3865 und die Vorsteuer daraus auf dem Zwischenkonto (#2181). Die Steuer ist
  // mit 19,00 € höher als jede Position: Ein Rundungsrest gehört trotzdem in den Aufwand
  it.each([
    ["ohne Vorsteuerabzug", 0],
    ["mit halbem Vorsteuerabzug", 5_000],
    ["mit vollem Vorsteuerabzug", 10_000],
  ] as const)("%s: der Rundungsrest im Aufwand", (_name, anteil) => {
    const kategorien = ["software", "geldverkehr", "werbung", "edv", "buero", "porto", "telefon", "fortbildung", "beratung", "sonstiges"] as const;
    const totals: InvoiceTotals = { net: 10_000, tax: 1_900, gross: 10_000, taxes: [{ rate: 1900, base: 10_000, tax: 1_900 }] };
    const positionen = kategorien.map((category) => ({ category, taxRate: 1900 as const, net: 1_000, tax: 190 }));
    const lines = documentSplitPosting(totals, positionen, kr, "einzelunternehmen", "bank", anteil, "eu", false, true);
    expect(lines.some((l) => l.account === ACCOUNTS[kr].ustRcNochNichtEntstanden)).toBe(true);
    const offen = lines.filter((l) => l.account === ACCOUNTS[kr].verbindlichkeiten);
    const gesamt = offen.reduce((s, l) => s + l.debit - l.credit, 0);
    const uebrige = lines.filter((l) => !offen.includes(l));
    for (const [bezahlt, rest] of [
      [5_002, 502],
      [4_998, 498],
    ] as const) {
      const { zeilen } = euerAusZeilen(kr, zahlungsAnteil(kr, uebrige, gesamt, -bezahlt), "sonst", leereEuerAusJournal());
      expect(zeilen.vereinnahmteUst ?? 0).toBe(0);
      expect(Object.values(zeilen).sort()).toEqual([...kategorien.slice(1).map(() => 500), rest].sort());
    }
  });
});

describe("Schuldet jemand selbst Umsatzsteuer (§ 18 Abs. 4a UStG)?", () => {
  it.each(["tax89", "tax93", "kz47", "kz85"] as const)("ja mit Steuer in %s, auch wenn eine Gutschrift sie mindert", (feld) => {
    expect(schuldetSelbst({ tax89: 0, tax93: 0, kz47: 0, kz85: 0, [feld]: 1 })).toBe(true);
    expect(schuldetSelbst({ [feld]: -1 })).toBe(true);
  });

  it("nein ohne diese Steuer", () => {
    expect(schuldetSelbst({ tax89: 0, tax93: 0, kz47: 0, kz85: 0 })).toBe(false);
    expect(schuldetSelbst({})).toBe(false);
  });

  // DATEV-Kontenrahmen: § 13b 19 % und ohne Satz, Erwerb 19 % und 7 %; die geparkte Steuer (1725/3865) ist noch nicht entstanden
  it.each([
    ["SKR03", ["1787", "1785", "1774", "1772"], "1725"],
    ["SKR04", ["3837", "3835", "3804", "3802"], "3865"],
  ] as const)("Konten der entstandenen Steuer im %s, ohne die geparkte", (kr, konten, geparkt) => {
    expect(selbstGeschuldeteUstKonten(kr).sort()).toEqual([...konten].sort());
    expect(selbstGeschuldeteUstKonten(kr)).not.toContain(geparkt);
  });
});

/** § 19 Abs. 1 Satz 2, § 18 Abs. 4a UStG (#4171) */
describe("ustErklaerungGeschuldet", () => {
  const geschuldet = (kleinunternehmer: boolean, year: number, figures: Parameters<typeof schuldetSelbst>[0] = {}) =>
    ustErklaerungGeschuldet(kleinunternehmer, year, schuldetSelbst(figures));

  it.each([
    ["Erwerb zu 19 %", { tax89: 19_000 }],
    ["Erwerb zu 7 %", { tax93: 7_000 }],
    ["§ 13b, EU-Leistung", { kz47: 19_000 }],
    ["§ 13b, Drittland und Bauleistung", { kz85: 19_000 }],
  ])("Kleinunternehmer ab 2024 mit %s: abzugeben", (_name, figures) => {
    expect(geschuldet(true, 2026, figures)).toBe(true);
  });

  it("Kleinunternehmer ohne selbst geschuldete Steuer: erst ab 2024 nicht mehr; sonst immer", () => {
    expect(geschuldet(true, 2023)).toBe(true);
    expect(geschuldet(true, 2024, { tax89: 0, tax93: 0, kz47: 0, kz85: 0 })).toBe(false);
    expect(geschuldet(false, 2026)).toBe(true);
  });
});
