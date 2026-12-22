import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));
const { blockerFor } = await import("./legacy-open-gruende.ts");

describe("Neutraler Grund Umsatzsteuer", () => {
  const voucher = (tax: number) =>
    ({
      number: "B-1",
      contactName: "Finanzamt",
      categories: [],
      tax,
      direction: "ausgabe",
      source: "sevdesk",
      currency: "EUR",
      date: "2025-01-01",
      type: "x",
      taxes: [],
      gross: 100,
      raw: {},
    }) as never;
  const input = (accountKinds: (string | null)[]) =>
    ({
      state: { open: 100, issue: null },
      cutoff: "2025-12-31",
      hasPdf: true,
      fileState: null,
      accountKinds,
      rechtsform: "einzelunternehmen",
      effectiveGross: 100,
      accountingTypeUnclear: false,
      onlyNonDeductible: false,
    }) as never;

  it("nennt die Option mit ihrem Namen aus „Buchen als“ (#3029)", () => {
    expect(blockerFor(voucher(1900), input(["umsatzsteuer"]))).toBe(
      "Umsatzsteuer an das Finanzamt – kein Beleg in Haben; die Zahlung im Bankabgleich als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ zuordnen, aus Jahreserklärung oder Bescheid als „Steuerzahlung“",
    );
  });

  it("nennt bei Umsatzsteuer und Säumniszuschlag (SKR03 2103, SKR04 7303) im selben Beleg auch die Umsatzsteuer", () => {
    expect(blockerFor(voucher(0), input(["umsatzsteuer", null]))).toBe(
      "teils Privates, Darlehen, Umsatzsteuer an das Finanzamt oder Steuern vom Einkommen – in sevDesk prüfen und von Hand erfassen",
    );
  });
});
