import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sameOrderDocument } from "./lexoffice-auftraege-vergleich.ts";

// Form nach developers.lexware.io (Quotations und Delivery Notes Endpoint). Namen, Nummern und Beträge erfunden.
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/lexoffice/${name}`, import.meta.url), "utf8"));

const QUOTATION = fixture("quotation.json");
const DELIVERY_NOTE = fixture("delivery-note.json");

/** Dasselbe Angebot, wie webSalesDocument es aus der Sicherung baut: ohne Gültigkeit und Artikelkennung, Belegdatum mit Uhrzeit */
const AUS_SICHERUNG = {
  id: QUOTATION.id,
  voucherStatus: "accepted",
  voucherNumber: "AG0001",
  voucherDate: "2025-09-01T09:12:00.000+02:00",
  title: "Angebot",
  introduction: "Gern bieten wir Ihnen an:",
  remark: "Wir freuen uns auf Ihren Auftrag.",
  address: { contactId: "c0000000-0000-4000-8000-000000000001", ...(QUOTATION.address as object), supplement: undefined },
  lineItems: [
    {
      type: "service",
      name: "Einrichtung",
      description: "Lagersoftware vor Ort einrichten",
      quantity: 5,
      unitName: "Stunde",
      unitPrice: { currency: "EUR", netAmount: 100, grossAmount: 119, taxRatePercentage: 19 },
      discountPercentage: 0,
      lineItemAmount: 500,
    },
  ],
  totalPrice: { currency: "EUR", totalNetAmount: 500, totalGrossAmount: 595, totalTaxAmount: 95 },
  paymentConditions: {},
  closingInvoice: false,
  claimedGrossAmount: 595,
};

const gleich = (
  art: Parameters<typeof sameOrderDocument>[0],
  archiviert: [Record<string, unknown>, "api" | "web" | null],
  heute: [Record<string, unknown>, "api" | "web"],
) => sameOrderDocument(art, { raw: archiviert[0], via: archiviert[1] }, { raw: heute[0], via: heute[1] });

describe("sameOrderDocument: derselbe Weg", () => {
  it("Status, Version, Änderungszeit, Dateien und verknüpfte Belege dürfen sich ändern", () => {
    const spaeter = {
      ...QUOTATION,
      voucherStatus: "accepted",
      version: 9,
      updatedDate: "2026-01-01T00:00:00.000+01:00",
      files: { documentFileId: "f1" },
      relatedVouchers: [],
    };
    expect(gleich("quotation", [{ ...QUOTATION, importedVia: "api" }, "api"], [spaeter, "api"])).toBe(true);
  });

  it.each([
    ["die Gültigkeit", { expirationDate: "2025-12-31T00:00:00.000+01:00" }],
    ["die Zahlungsbedingungen", { paymentConditions: { paymentTermLabel: "Vorkasse", paymentTermDuration: 0 } }],
    ["eine wahlweise Position", { lineItems: [{ ...(QUOTATION.lineItems as object[])[0], optional: true }] }],
    ["ein gestrichener Schlusstext", { remark: undefined }],
  ])("jede andere Änderung zählt: %s", (_was, aenderung) => {
    expect(gleich("quotation", [QUOTATION, "api"], [{ ...QUOTATION, ...aenderung }, "api"])).toBe(false);
  });

  it("null, leer und fehlend sind dieselbe fehlende Angabe, die Reihenfolge der Schlüssel zählt nicht", () => {
    const { remark: _, ...ohne } = QUOTATION;
    const umgekehrt = Object.fromEntries(Object.entries({ ...ohne, remark: "" }).reverse());
    expect(gleich("quotation", [{ ...ohne, remark: null }, "api"], [umgekehrt, "api"])).toBe(true);
  });

  it("Sicherung zu Sicherung: die eingebettete Web-Rohantwort (web, inkl. files und billingStatus) zählt nicht", () => {
    const ohnePdf = {
      ...AUS_SICHERUNG,
      voucherStatus: "open",
      importedVia: "web",
      quelle: "lexware-web",
      web: { list: { billingStatus: "open" }, files: [] },
    };
    const mitPdf = {
      ...AUS_SICHERUNG,
      voucherStatus: "accepted",
      quelle: "lexware-web",
      web: { list: { billingStatus: "accepted" }, files: [{ role: "pdf", path: "dateien/1/AG0001.pdf" }] },
    };
    expect(gleich("quotation", [ohnePdf, "web"], [mitPdf, "web"])).toBe(true);
    expect(gleich("quotation", [ohnePdf, "web"], [{ ...mitPdf, remark: "Geänderter Schlusstext" }, "web"])).toBe(false);
  });
});

describe("sameOrderDocument: von der Public API zur Sicherung und zurück", () => {
  it("unverändert: Uhrzeit am Belegdatum, Rabatt 0, fehlende Gültigkeit und Artikelkennung der Sicherung stören nicht", () => {
    expect(gleich("quotation", [QUOTATION, "api"], [AUS_SICHERUNG, "web"])).toBe(true);
    expect(gleich("quotation", [AUS_SICHERUNG, "web"], [QUOTATION, "api"])).toBe(true);
  });

  it("ohne bekannten Weg am archivierten Dokument gilt derselbe vorsichtige Vergleich", () => {
    expect(gleich("quotation", [QUOTATION, null], [QUOTATION, "api"])).toBe(true);
    expect(gleich("quotation", [QUOTATION, null], [{ ...QUOTATION, title: "Angebot 2" }, "api"])).toBe(false);
  });

  it.each([
    ["ein anderer Tag", { voucherDate: "2025-09-02T09:12:00.000+02:00" }],
    ["ein anderer Titel", { title: "Kostenvoranschlag" }],
    ["eine andere Anschrift", { address: { ...AUS_SICHERUNG.address, street: "Nebenstr. 2" } }],
    ["eine andere Menge", { lineItems: [{ ...AUS_SICHERUNG.lineItems[0], quantity: 6 }] }],
    ["eine Position mehr", { lineItems: [...AUS_SICHERUNG.lineItems, { type: "text", name: "Hinweis" }] }],
    ["eine andere Summe", { totalPrice: { ...AUS_SICHERUNG.totalPrice, totalGrossAmount: 600 } }],
  ])("geändert: %s", (_was, aenderung) => {
    expect(gleich("quotation", [QUOTATION, "api"], [{ ...AUS_SICHERUNG, ...aenderung }, "web"])).toBe(false);
  });

  // Aus der zweiten Runde des Reviews: Eine von Hand gepackte Sicherung mit derselben Kennung, demselben Tag und denselben
  // Summen, sonst leer, darf ihr PDF nicht an das archivierte Angebot hängen
  it("was der Sicherung fehlt, gilt nicht als gleich", () => {
    const fastLeer = { id: QUOTATION.id, voucherDate: QUOTATION.voucherDate, lineItems: [{}], totalPrice: AUS_SICHERUNG.totalPrice };
    expect(gleich("quotation", [QUOTATION, "api"], [fastLeer, "web"])).toBe(false);
    expect(gleich("quotation", [AUS_SICHERUNG, "web"], [fastLeer, "web"])).toBe(false);
  });

  it("Lieferschein: Preise stehen nicht darauf und zählen nicht, die Positionen schon", () => {
    const positionen = DELIVERY_NOTE.lineItems as Record<string, unknown>[];
    const ausSicherung = {
      ...DELIVERY_NOTE,
      deliveryTerms: undefined,
      lineItems: positionen.map(({ unitPrice: _, ...p }) => ({ ...p, discountPercentage: 0 })),
      totalPrice: { currency: "EUR", totalNetAmount: 0, totalGrossAmount: 0, totalTaxAmount: 0 },
    };
    expect(gleich("deliverynote", [DELIVERY_NOTE, "api"], [ausSicherung, "web"])).toBe(true);
    expect(
      gleich(
        "deliverynote",
        [DELIVERY_NOTE, "api"],
        [{ ...ausSicherung, lineItems: [{ ...ausSicherung.lineItems[0], quantity: 3 }, ausSicherung.lineItems[1]!] }, "web"],
      ),
    ).toBe(false);
  });
});
