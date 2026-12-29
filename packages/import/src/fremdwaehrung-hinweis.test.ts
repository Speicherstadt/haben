import { describe, expect, it } from "vitest";
import { finish } from "./common.ts";

/* Der Hinweis bleibt am Import gespeichert; bei CAMT kommt die Währung ungeprüft aus dem Attribut Ccy */
const hinweis = (waehrungen: string[]) =>
  finish({
    format: "camt053",
    currency: "EUR",
    transactions: waehrungen.map((currency, index) => ({
      bookingDate: "2026-01-07",
      amount: 100,
      currency,
      counterpartyName: "",
      purpose: "",
      index,
    })),
    warnings: [],
  }).warnings;

describe("Hinweis zur Fremdwährung", () => {
  it("nennt ein bis zwei Währungen im Wortlaut", () => {
    expect(hinweis(["USD", "CHF", "USD"])).toEqual(["Fremdwährung in der Datei: USD, CHF. Haben bucht nur in Euro."]);
  });

  it("nennt höchstens zehn, gekürzt, und dazu die Zahl der weiteren", () => {
    const lang = Array.from({ length: 500 }, (_, i) => `${i}-${"X".repeat(5_000)}`);
    const zehn = lang.slice(0, 10).map((c) => `${c.slice(0, 100)}…`);
    expect(hinweis(lang)).toEqual([`Fremdwährung in der Datei: ${zehn.join(", ")} und 490 weitere. Haben bucht nur in Euro.`]);
  });
});
