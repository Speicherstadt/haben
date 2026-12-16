import { parseEInvoiceXml } from "@speicherstadt/einvoice/read";
import { describe, expect, it } from "vitest";
import { pdfData } from "./pdf.ts";
import { quotePdfData, type QuoteDocument } from "./quote.ts";
import { sampleDocument } from "./samples.ts";
import { buildEInvoice } from "./xml.ts";

/*
 * Eigener Satz unter der Summe (#1211): Der Zahlungssatz der Rechnung und der Schlusssatz des Angebots kommen aus den
 * Firmendaten, mit eingesetzten Platzhaltern (apps/web, rechnungen/beleg-platzhalter.ts). Er ersetzt nur den Grundsatz;
 * Skonto folgt dahinter, Lastschrift, „bereits bezahlt“, Storno und Korrektur behalten ihre Sätze. Beispielrechnung vom
 * 02.10.2026 über 17.409,58 €, fällig am 16.10.2026.
 */
const eigener = "Bitte zahle 17.409,58 € bis zum 16.10.2026.";

describe("Eigener Zahlungssatz auf der Rechnung (#1211)", () => {
  it("steht statt der Bitte um Überweisung", () => {
    expect(pdfData({ ...sampleDocument(), paymentText: eigener }).payment).toBe(eigener);
  });

  it("lässt die Skontostufen dahinter stehen", () => {
    const skonto = [{ days: 10, percent: 200 }];
    expect(pdfData({ ...sampleDocument(), skonto, paymentText: eigener }).payment).toBe(
      // Prozent und Beträge mit geschütztem Leerzeichen vor % und €
      `${eigener} Bei Zahlung bis zum 12.10.2026 gewähren wir 2\u00a0% Skonto (348,19\u00a0€); Sie überweisen dann 17.061,39\u00a0€.`,
    );
  });

  it("ändert Lastschrift, bereits bezahlt und Storno nicht", () => {
    const directDebit = {
      mandateReference: "KD-1042-01",
      creditorId: "DE98ZZZ09999999999",
      debtorIban: "DE02120300000000202051",
      collectionDate: "2026-11-30",
    };
    expect(pdfData({ ...sampleDocument(), directDebit, paymentText: eigener }).payment).toContain("per SEPA-Lastschrift");
    expect(pdfData({ ...sampleDocument(), paidPayment: { paidVia: "eBay", paidOn: "2026-10-01" }, paymentText: eigener }).payment).toBe(
      "Der Betrag wurde am 01.10.2026 über eBay bezahlt.",
    );
    expect(pdfData({ ...sampleDocument({ kind: "storno" }), paymentText: eigener }).payment).toBe("Die ursprüngliche Rechnung wird storniert.");
  });

  it("ohne eigenen Satz bleibt die Vorgabe", () => {
    expect(pdfData(sampleDocument()).payment).toBe("Bitte überweisen Sie den Betrag bis zum 16.10.2026 unter Angabe der Rechnungsnummer.");
  });

  it.each(["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const)("ändert die Zahlungsbedingungen im XML nicht (%s, BT-20)", async (format) => {
    const { xml } = await buildEInvoice({ ...sampleDocument({ format }), paymentText: eigener });
    expect(parseEInvoiceXml(xml).paymentTerms).toBe("Zahlbar ohne Abzug bis zum 16.10.2026 (14 Tage).");
    expect(xml).not.toContain(eigener);
  });
});

describe("Eigener Schlusssatz auf dem Angebot (#1211)", () => {
  const angebot = (overrides: Partial<QuoteDocument> = {}): QuoteDocument => {
    const { seller, buyer, lines, totals } = sampleDocument();
    return { number: "AN-2026-007", issueDate: "2026-10-01", validUntil: "2026-10-31", seller, buyer, lines, totals, ...overrides };
  };

  it("steht statt „Dieses Angebot gilt bis …“", () => {
    const satz = "Gültig bis 31.10.2026. Wir freuen uns auf deinen Auftrag.";
    expect(quotePdfData(angebot({ closingText: satz })).payment).toBe(satz);
  });

  it("ohne eigenen Satz bleibt die Vorgabe", () => {
    expect(quotePdfData(angebot()).payment).toBe("Dieses Angebot gilt bis zum 31.10.2026. Wir freuen uns auf Ihren Auftrag.");
  });
});
