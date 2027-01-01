import { describe, expect, it } from "vitest";
import { lexwareImportVat } from "./legacy-einfuhr.ts";
import { legacyVatByMonth, type LegacyVatVoucher } from "./legacy-vat.ts";

/* Einfuhrumsatzsteuer aus Lexware Office in Kz 62 (#4615). Beträge erfunden. */

const EINFUHR = { name: "Einfuhrumsatzsteuer", net: 19_000 };

describe("lexwareImportVat", () => {
  it("summiert nur die Positionen mit der Kategorie", () => {
    expect(lexwareImportVat([EINFUHR, { name: "Bezugsnebenkosten", net: 3_000 }, { ...EINFUHR, net: 500 }])).toBe(19_500);
    expect(lexwareImportVat([{ name: "Einfuhrumsatzsteuer (EUSt)", net: 700 }])).toBe(700);
    expect(lexwareImportVat([{ name: "Zölle und Einfuhrabgaben", net: 700 }])).toBe(0);
  });
});

describe("legacyVatByMonth mit Einfuhrumsatzsteuer", () => {
  const voucher = (date: string, importVat: number, extra: Partial<LegacyVatVoucher> = {}): LegacyVatVoucher => ({
    direction: "ausgabe",
    date,
    net: importVat,
    tax: 0,
    gross: importVat,
    taxes: [{ rate: 0, net: importVat, tax: 0 }],
    payments: [{ date: "2026-06-10", amount: importVat }],
    importVat,
    ...extra,
  });

  it.each(["ist", "soll"] as const)("zählt nach Belegdatum, eine Gutschrift mindert (%s)", (versteuerung) => {
    const months = legacyVatByMonth([voucher("2026-04-03", 19_000), voucher("2026-05-02", 9_500), voucher("2026-05-20", -2_000)], versteuerung);
    expect(months.map((m) => [m.month, m.kz62, m.kz66])).toEqual([
      ["2026-04", 19_000, 0],
      ["2026-05", 7_500, 0],
    ]);
  });

  it("zählt bei einer Minderung des Belegs nicht doppelt", () => {
    const months = legacyVatByMonth([voucher("2026-04-03", 19_000, { reductions: [{ date: "2026-05-02", amount: 100 }] })], "soll");
    expect(months.reduce((sum, m) => sum + m.kz62, 0)).toBe(19_000);
  });
});
