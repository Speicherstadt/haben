import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { eRechnungAnsicht } from "./e-rechnung-ansicht.ts";
import { verschlankt } from "./e-rechnung-kompakt.ts";
import { codeTeile } from "./e-rechnung-marke.ts";

// Angriffe und widersprüchliche Angaben eines Absenders, beim Verschlanken der Ansicht (#3902)
const rechnung = (abrechnung: string, lieferung = "", kopf = "") =>
  `<CrossIndustryInvoice><SupplyChainTradeTransaction>${lieferung}<ApplicableHeaderTradeAgreement>${kopf}</ApplicableHeaderTradeAgreement><ApplicableHeaderTradeSettlement>${abrechnung}</ApplicableHeaderTradeSettlement></SupplyChainTradeTransaction></CrossIndustryInvoice>`;
const summen = (inhalt: string) => `<SpecifiedTradeSettlementHeaderMonetarySummation>${inhalt}</SpecifiedTradeSettlementHeaderMonetarySummation>`;
const zeitraum = (tag: string) =>
  `<BillingSpecifiedPeriod><StartDateTime><DateTimeString format="102">${tag}</DateTimeString></StartDateTime></BillingSpecifiedPeriod>`;

function ansehen(xml: string) {
  const ansicht = eRechnungAnsicht(readEInvoiceDocument(xml));
  const start = performance.now();
  const kompakt = verschlankt(ansicht);
  return { dauer: performance.now() - start, text: JSON.stringify(kompakt), abschnitte: kompakt.alles.abschnitte };
}

describe("Angriff: das Verschlanken", () => {
  it("viele Lieferungen und eine lange Käuferstraße blockieren den Server nicht", () => {
    const lieferung =
      "<ApplicableHeaderTradeDelivery><ShipToTradeParty><PostalTradeAddress><LineOne>x</LineOne></PostalTradeAddress></ShipToTradeParty></ApplicableHeaderTradeDelivery>";
    const kaeufer = `<BuyerTradeParty><PostalTradeAddress><LineOne>${"a\n".repeat(500_000)}</LineOne></PostalTradeAddress></BuyerTradeParty>`;
    expect(ansehen(rechnung("", lieferung.repeat(1500), kaeufer)).dauer).toBeLessThan(1000);
  }, 60_000);

  it("tausende halbe Marken als Code blockieren weder Server noch Anzeige", () => {
    const xml = rechnung(`<ApplicableTradeTax><CategoryCode>${"\uE000".repeat(100_000)}</CategoryCode></ApplicableTradeTax>`);
    const start = performance.now();
    const { text } = ansehen(xml);
    codeTeile("\uE000".repeat(100_000));
    expect(performance.now() - start).toBeLessThan(1000);
    expect(text).not.toContain("\uE000\uE000");
  }, 60_000);

  it("eine Marke aus der Datei versteckt nichts im Tooltip", () => {
    const marke = "\uE000harmlos\uE001GEHEIM\uE002";
    const xml = `<CrossIndustryInvoice><ExchangedDocument><IncludedNote><Content>${marke}</Content></IncludedNote></ExchangedDocument><SupplyChainTradeTransaction><ApplicableHeaderTradeSettlement><InvoiceCurrencyCode>\uE000\uE001\uE002</InvoiceCurrencyCode>${summen(`<GrandTotalAmount currencyID="${marke}">1</GrandTotalAmount>`)}</ApplicableHeaderTradeSettlement></SupplyChainTradeTransaction></CrossIndustryInvoice>`;
    const { text } = ansehen(xml);
    expect(text).toContain("harmlosGEHEIM");
    expect(text).not.toMatch(/[\uE000-\uE002]/);
  });

  it("viele fällige Beträge ohne Gesamtbetrag blockieren den Server nicht", () => {
    expect(ansehen(rechnung(summen("<DuePayableAmount>1</DuePayableAmount>".repeat(19_000)))).dauer).toBeLessThan(1000);
  }, 60_000);

  it("lose Verwendungszwecke stehen nicht in jeder Zahlung noch einmal", () => {
    const xml = rechnung(
      "<PaymentReference>x</PaymentReference>".repeat(1000) + "<SpecifiedTradeSettlementPaymentMeans><a/></SpecifiedTradeSettlementPaymentMeans>".repeat(1000),
    );
    expect(ansehen(xml).text.length).toBeLessThan(2_000_000);
  }, 60_000);

  it("ein loser Steuerbetrag steht nicht in jedem Summenblock noch einmal", () => {
    const xml = `<Invoice>${"<TaxTotal><TaxAmount>1</TaxAmount></TaxTotal>".repeat(1000)}${"<LegalMonetaryTotal><a/></LegalMonetaryTotal>".repeat(1000)}</Invoice>`;
    expect(ansehen(xml).text.length).toBeLessThan(2_000_000);
  }, 60_000);

  it("zehntausende Anhänge füllen nicht die Antwort", () => {
    const xml = `<Invoice>${"<AdditionalDocumentReference><ID>a</ID></AdditionalDocumentReference>".repeat(20_000)}</Invoice>`;
    const ansicht = eRechnungAnsicht(readEInvoiceDocument(xml));
    expect([ansicht.anhaenge.length, ansicht.gekuerzt]).toEqual([500, true]);
  }, 60_000);

  it("Anhänge verlieren die Marken aus der Datei", () => {
    const xml = `<Invoice><AdditionalDocumentReference><ID>\uE000a\uE001b\uE002</ID><DocumentDescription>\uE000a\uE001b\uE002</DocumentDescription></AdditionalDocumentReference></Invoice>`;
    expect(JSON.stringify(eRechnungAnsicht(readEInvoiceDocument(xml)).anhaenge)).not.toMatch(/[\uE000-\uE002]/);
  });

  it("ein zweiter Summenblock verschwindet nicht", () => {
    const xml = rechnung(summen("<GrandTotalAmount>100</GrandTotalAmount>") + summen("<GrandTotalAmount>9999</GrandTotalAmount>"));
    expect(ansehen(xml).text).toContain("9.999,00");
  });

  it("ein zweiter Abrechnungszeitraum verschwindet nicht", () => {
    expect(ansehen(rechnung(zeitraum("20260101") + zeitraum("20200101"))).text).toContain("01.01.2020");
  });

  it("der fällige Betrag steht da, wenn trotz Vorauszahlung alles fällig ist", () => {
    const xml = rechnung(summen("<GrandTotalAmount>100</GrandTotalAmount><TotalPrepaidAmount>90</TotalPrepaidAmount><DuePayableAmount>100</DuePayableAmount>"));
    const zeilen = ansehen(xml).abschnitte.find((abschnitt) => abschnitt.bg === "BG-22")?.zeilen;
    expect(zeilen?.some((zeile) => zeile.bt === "BT-115")).toBe(true);
  });
});
