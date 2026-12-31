import { describe, expect, it } from "vitest";
import { pdfData, renderInvoiceDraftPdf, renderInvoicePdf } from "./pdf.ts";
import { sampleDocument } from "./samples.ts";
import type { InvoiceDocument, InvoiceKind } from "./types.ts";
import { buildEInvoice } from "./xml.ts";

/*
 * Storno und Korrektur zu einer Rechnung, deren festgeschriebene Texte das PDF nicht setzen kann (#4418), etwa aus einem
 * Fremdsystem übernommen: Im PDF steht das Ersatzzeichen, im XML der genaue Text.
 */

const zeile = (description: string) => ({ description, quantity: 1000, unit: "Psch." as const, unitPrice: 10_000, taxRate: 1900 as const });

function beleg(kind: InvoiceKind, over: Partial<InvoiceDocument> = {}): InvoiceDocument {
  const doc = sampleDocument({ kind });
  return { ...doc, corrects: { number: "2026-東", issueDate: "2026-09-30" }, buyer: { ...doc.buyer, name: "東京 GmbH", strasse: "Weg 京" }, ...over };
}

describe("Ersatzzeichen in Storno und Korrektur (#4418)", () => {
  it("Storno: alle Texte der Rechnung, Zeilenumbrüche bleiben", () => {
    const [position] = sampleDocument({ kind: "storno", lines: [zeile("x")] }).lines;
    const doc = beleg("storno", {
      lines: [{ ...position!, description: "Rechnung 2026-東\nzweite Zeile" }],
      references: { buyerOrder: "PO-東" },
      deliveryAddress: { name: "東 Lager", strasse: "Tor 1", plz: "93047", ort: "Regensburg", land: "DE" },
      taxTreatment: "steuerfrei",
      exemptionReason: "Steuerfrei 東",
    });
    const data = JSON.stringify(pdfData(doc));
    expect(data).not.toMatch(/[東京]/);
    for (const text of ["Rechnung 2026-□ vom", "□□ GmbH", "Weg □", "Rechnung 2026-□\\nzweite Zeile", "PO-□", "□ Lager", "Steuerfrei □"])
      expect(data).toContain(text);
    expect(() => renderInvoicePdf(doc)).not.toThrow();
  });

  it("Korrektur: nur, was der Entwurf nicht ändern lässt (Nummer und Käufer der Rechnung); eigener Text scheitert wie sonst", () => {
    const data = JSON.stringify(pdfData(beleg("korrektur")));
    expect(data).not.toMatch(/[東京]/);
    expect(data).toContain("2026-□");
    expect(() => renderInvoiceDraftPdf(beleg("korrektur"))).not.toThrow();
    expect(() => renderInvoicePdf(beleg("korrektur", { references: { buyerOrder: "PO-東" } }))).toThrow(/could not be displayed/);
  });

  it("Rechnung: ersetzt nichts, auch wenn sie eine andere ersetzt, außer deren Nummer", () => {
    const { corrects, buyer } = beleg("rechnung");
    expect(() => renderInvoicePdf({ ...sampleDocument(), buyer })).toThrow(/could not be displayed/);
    expect(() => renderInvoicePdf({ ...sampleDocument(), ...(corrects ? { corrects } : {}) })).not.toThrow();
  });

  it("das XML des Stornos nennt Rechnung und Käufer genau (BT-25, BT-44)", async () => {
    const { xml } = await buildEInvoice(beleg("storno"));
    expect(xml).toContain("2026-東");
    expect(xml).toContain("東京 GmbH");
    expect(xml).not.toContain("□");
  });

  it("lässt ein druckbares Storno unverändert", () => {
    const doc = sampleDocument({ kind: "storno" });
    expect(JSON.stringify(pdfData(doc))).not.toContain("□");
  });
});
