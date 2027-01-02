import { describe, expect, it } from "vitest";
import { legacyVatByMonth, type LegacyVatVoucher } from "./legacy-vat.ts";

/** 1.000 € zu 19 % und 1.000 € zu 7 %, der Teil mit 7 % am 15.01.2025 mit einer Gutschrift verrechnet (#4519) */
const invoice = (payments: LegacyVatVoucher["payments"]): LegacyVatVoucher => ({
  direction: "einnahme",
  date: "2024-12-01",
  net: 200_000,
  tax: 26_000,
  gross: 226_000,
  taxes: [
    { rate: 1900, net: 100_000, tax: 19_000 },
    { rate: 700, net: 100_000, tax: 7_000 },
  ],
  credited: { date: "2025-01-15", shares: [{ rate: 700, base: 100_000, tax: 7_000 }] },
  payments,
});
const months = (voucher: LegacyVatVoucher) => Object.fromEntries(legacyVatByMonth([voucher], "ist").map((m) => [m.month, [m.kz81, m.tax81, m.kz86, m.tax86]]));

describe("Zahlungen einer Rechnung, die mit einer Gutschrift verrechnet ist (Ist)", () => {
  it("berichtigt eine Zahlung davor erst im Monat der Verrechnung", () => {
    expect(months(invoice([{ date: "2024-12-10", amount: 119_000 }]))).toEqual({
      "2024-12": [52_655, 10_004, 52_655, 3_686],
      "2025-01": [47_345, 8_996, -52_655, -3_686],
    });
  });

  it("verteilt eine Zahlung danach auf die übrigen Steuersätze", () => {
    expect(months(invoice([{ date: "2025-02-03", amount: 119_000 }]))).toEqual({ "2025-02": [100_000, 19_000, 0, 0] });
  });

  it("lässt die Zahlung stehen, wenn schon mehr bezahlt war, als übrig bleibt", () => {
    expect(months(invoice([{ date: "2024-12-10", amount: 226_000 }]))).toEqual({ "2024-12": [100_000, 19_000, 100_000, 7_000] });
    const full = invoice([{ date: "2024-12-10", amount: 226_000 }]);
    const credited = { date: "2025-01-15", shares: full.taxes.map((t) => ({ rate: t.rate, base: t.net, tax: t.tax })) };
    expect(months({ ...full, credited })).toEqual({ "2024-12": [100_000, 19_000, 100_000, 7_000] });
  });
});
