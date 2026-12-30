import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lexOrderExternalId, mapOrderDocument } from "./auftrag.ts";
import { lexSalesDocumentSchema } from "./types.ts";

// Form nach developers.lexware.io (Quotations und Delivery Notes Endpoint); Namen, Nummern und Beträge erfunden
const fixture = (name: string) =>
  lexSalesDocumentSchema.parse(JSON.parse(readFileSync(new URL(`../../test-fixtures/lexoffice/${name}`, import.meta.url), "utf8")));

describe("mapOrderDocument", () => {
  it("Angebot: Art, Nummer, Status, Kontakt und Summen in Cent; die Antwort bleibt als Rohdaten", () => {
    const quotation = fixture("quotation.json");
    expect(mapOrderDocument("quotation", quotation, "q1")).toEqual({
      externalId: "lexoffice/quotation/q1",
      kind: "AN",
      number: "AG0001",
      date: "2025-09-01",
      status: "accepted",
      contactLexofficeId: "97c5794f-8ab2-43ad-b459-c5980b055e4d",
      contactName: "Musterbau GmbH",
      currency: "EUR",
      net: 50_000,
      tax: 9_500,
      gross: 59_500,
      raw: quotation,
    });
  });

  it("Auftragsbestätigung ist AB", () => {
    expect(mapOrderDocument("orderconfirmation", fixture("quotation.json"), "o1")).toMatchObject({ externalId: "lexoffice/orderconfirmation/o1", kind: "AB" });
  });

  it("Lieferschein: ohne Summen und ohne Kontakt aus den Stammdaten", () => {
    expect(mapOrderDocument("deliverynote", fixture("delivery-note.json"), "d1")).toMatchObject({
      externalId: "lexoffice/deliverynote/d1",
      kind: "LI",
      number: "LS0007",
      date: "2025-09-20",
      status: "open",
      contactLexofficeId: null,
      contactName: "Werkstatt Nord e. K.",
      currency: "EUR",
      net: null,
      tax: null,
      gross: null,
    });
  });

  it("Lieferschein: Summen bleiben auch dann leer, wenn die Quelle welche nennt (Sicherung aus der Web-Oberfläche)", () => {
    const withTotals = { ...fixture("delivery-note.json"), totalPrice: { currency: "EUR", totalNetAmount: 0, totalGrossAmount: 0, totalTaxAmount: 0 } };
    expect(mapOrderDocument("deliverynote", withTotals, "d1")).toMatchObject({ net: null, tax: null, gross: null });
  });

  it("ohne gültiges Datum: null", () => {
    expect(mapOrderDocument("quotation", { ...fixture("quotation.json"), voucherDate: "" }, "q1")).toBeNull();
  });

  it("die Kennung trennt die Arten: dieselbe ID als Angebot und als Lieferschein sind zwei Dokumente", () => {
    expect(lexOrderExternalId("quotation", "x")).not.toBe(lexOrderExternalId("deliverynote", "x"));
  });
});
