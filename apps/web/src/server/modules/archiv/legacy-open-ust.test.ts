import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));

const { vatPaymentBlocker } = await import("./legacy-open-ust.ts");
const { sevdeskAccountKinds } = await import("./sevdesk-kategorie.ts");

describe("vatPaymentBlocker", () => {
  const base = {
    number: "UStVA-2025-12",
    contactName: "Finanzamt Bremen-Mitte",
    categories: [],
    tax: 0,
  } as unknown as Parameters<typeof vatPaymentBlocker>[0];

  it("meldet bei leerer Positionsliste (accountKinds = []) keine Sondervorauszahlung", () => {
    const accountKinds = sevdeskAccountKinds([], [], new Map());
    expect(accountKinds).toEqual([]);
    expect(vatPaymentBlocker(base, accountKinds)).toBe(
      "Umsatzsteuer an das Finanzamt – kein Beleg in Haben; die Zahlung im Bankabgleich als „Umsatzsteuer-Voranmeldung (Zahlung oder Erstattung)“ zuordnen, aus Jahreserklärung oder Bescheid als „Steuerzahlung“",
    );
  });

  it("nennt bei Sondervorauszahlung den passenden Zweck im Bankabgleich", () => {
    expect(vatPaymentBlocker(base, ["sondervorauszahlung"])).toBe(
      "Umsatzsteuer an das Finanzamt – kein Beleg in Haben; die Zahlung im Bankabgleich als „Sondervorauszahlung bei Dauerfristverlängerung (Zahlung oder Erstattung)“ zuordnen",
    );
  });

  it("nennt die Sondervorauszahlung nur, wenn jede Position darauf steht", () => {
    const voranmeldung = /als „Umsatzsteuer-Voranmeldung \(Zahlung oder Erstattung\)“ zuordnen/;
    expect(vatPaymentBlocker(base, ["sondervorauszahlung", "umsatzsteuer"])).toMatch(voranmeldung);
    expect(vatPaymentBlocker(base, ["umsatzsteuer", "sondervorauszahlung"])).toMatch(voranmeldung);
  });
});
