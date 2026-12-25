import { describe, expect, it } from "vitest";
import { buchungsbetrag } from "./buchungsbetrag.ts";
import { documentPosting } from "./document-posting.ts";
import { computeInvoiceTotals } from "./invoice.ts";
import { invoicePaymentPosting } from "./ist-zahlung.ts";
import { invoicePosting, type PostingLine } from "./posting.ts";

// Rechnung über 1.450,00 € netto, 275,50 € Umsatzsteuer, 1.725,50 € brutto
const totals = computeInvoiceTotals([{ quantity: 1000, unitPrice: 145_000, taxRate: 1900 }]);
const gegenbuchung = (lines: PostingLine[]) => lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));

describe("buchungsbetrag", () => {
  it.each([
    ["SKR03", "ist"],
    ["SKR04", "ist"],
    ["SKR03", "soll"],
    ["SKR04", "soll"],
  ] as const)("%s, %s: Rechnung und Zahlung zeigen den Rechnungsbetrag, auch in der Gegenbuchung", (kontenrahmen, versteuerung) => {
    for (const lines of [invoicePosting(totals, kontenrahmen, versteuerung), invoicePaymentPosting(totals, totals.gross, kontenrahmen, versteuerung)]) {
      expect(buchungsbetrag(kontenrahmen, lines)).toBe(172_550);
      expect(buchungsbetrag(kontenrahmen, gegenbuchung(lines))).toBe(172_550);
    }
  });

  it("nimmt bei § 13b die selbst geschuldete Steuer und die Vorsteuer daraus aus dem Betrag", () => {
    const beleg = { ...totals, gross: totals.net };
    expect(buchungsbetrag("SKR03", documentPosting(beleg, "software", "SKR03", "einzelunternehmen", "bank", true, undefined, 0, "eu"))).toBe(145_000);
  });

  it("zählt eine Umbuchung nur zwischen Steuerkonten voll", () => {
    const umbuchung = [
      { account: "1576", debit: 1_900, credit: 0 },
      { account: "1548", debit: 0, credit: 1_900 },
    ];
    expect(buchungsbetrag("SKR03", umbuchung)).toBe(1_900);
  });

  it("zählt eine Meldebuchung ohne Betrag als 0", () => {
    expect(buchungsbetrag("SKR04", [{ account: "1200", debit: 0, credit: 0 }])).toBe(0);
  });
});
