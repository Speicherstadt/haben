import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { eRechnungAnsicht } from "./e-rechnung-ansicht.ts";

// Angriffe eines Absenders, dessen E-Rechnung der Inhaber nur ansieht (#3902)
const rechnung = (abrechnung: string, positionen = "") =>
  `<CrossIndustryInvoice><SupplyChainTradeTransaction>${positionen}<ApplicableHeaderTradeSettlement>${abrechnung}</ApplicableHeaderTradeSettlement></SupplyChainTradeTransaction></CrossIndustryInvoice>`;
const summen = (inhalt: string) => `<SpecifiedTradeSettlementHeaderMonetarySummation>${inhalt}</SpecifiedTradeSettlementHeaderMonetarySummation>`;

function ansehen(xml: string) {
  const dokument = readEInvoiceDocument(xml);
  const start = performance.now();
  const ansicht = eRechnungAnsicht(dokument);
  return { dauer: performance.now() - start, groesse: JSON.stringify(ansicht).length };
}

describe("Angriff: E-Rechnung legt die Ansicht lahm", () => {
  it("ein Betrag aus 100 000 Ziffern blockiert den Server nicht", () => {
    const { dauer } = ansehen(rechnung(summen(`<GrandTotalAmount>${"1".repeat(100_000)}</GrandTotalAmount>`)));
    expect(dauer).toBeLessThan(1000);
  }, 60_000);

  it("eine Menge mit 100 000 Nullen blockiert den Server nicht", () => {
    const position = `<IncludedSupplyChainTradeLineItem><SpecifiedLineTradeDelivery><BilledQuantity unitCode="C62">1.${"0".repeat(100_000)}1</BilledQuantity></SpecifiedLineTradeDelivery></IncludedSupplyChainTradeLineItem>`;
    expect(ansehen(rechnung("", position)).dauer).toBeLessThan(1000);
  }, 60_000);

  it("ein langer Elementname wird nicht in jeder Zeile wiederholt", () => {
    const name = "n".repeat(10_000);
    const xml = rechnung(`<${name}>${"<a>1</a>".repeat(2000)}</${name}>`);
    expect(xml.length).toBeLessThan(40_000);
    expect(ansehen(xml).groesse).toBeLessThan(2_000_000);
  });

  it("ein Elementname in Megabyte-Länge belegt nicht je Zeile Speicher", () => {
    const name = "n".repeat(100_000);
    const dokument = readEInvoiceDocument(rechnung(`<${name}>${"<a>1</a>".repeat(6000)}</${name}>`));
    const belegt = () => {
      (globalThis as { Bun?: { gc: (sofort: boolean) => void } }).Bun?.gc(true);
      return process.memoryUsage().heapUsed;
    };
    const vorher = belegt();
    const ansicht = eRechnungAnsicht(dokument);
    expect(belegt() - vorher).toBeLessThan(200_000_000);
    expect(ansicht.gekuerzt).toBe(true);
  }, 60_000);

  it("ein langer Währungscode wird nicht hinter jedem Betrag wiederholt", () => {
    const xml = rechnung(`<InvoiceCurrencyCode>${"x".repeat(10_000)}</InvoiceCurrencyCode>${summen("<GrandTotalAmount>1</GrandTotalAmount>".repeat(2000))}`);
    expect(xml.length).toBeLessThan(100_000);
    expect(ansehen(xml).groesse).toBeLessThan(2_000_000);
  });
});
