import { describe, expect, it } from "vitest";
import { glypheFehlt } from "./ersatzzeichen.ts";
import { pdfData, renderInvoiceDraftPdf, renderInvoicePdf } from "./pdf.ts";
import { sampleDocument } from "./samples.ts";
import { characterInPdf } from "./satz.ts";
import type { InvoiceDocument, InvoiceKind } from "./types.ts";
import { buildEInvoice } from "./xml.ts";

/*
 * Storno und Korrektur zu einer Rechnung, deren festgeschriebene Texte das PDF nicht setzen kann (#4418), etwa aus einem
 * Fremdsystem übernommen: Scheitert das PDF daran, steht im zweiten Versuch das Ersatzzeichen, im XML der genaue Text.
 */

const zeile = (description: string) => ({ description, quantity: 1000, unit: "Psch." as const, unitPrice: 10_000, taxRate: 1900 as const });

function beleg(kind: InvoiceKind, over: Partial<InvoiceDocument> = {}): InvoiceDocument {
  const doc = sampleDocument({ kind });
  return {
    ...doc,
    corrects: { number: "2026-東", issueDate: "2026-09-30" },
    buyer: { ...doc.buyer, name: "東京 GmbH", strasse: "Weg 京" },
    ersatzzeichen: true,
    ...over,
  };
}

describe.skipIf(await characterInPdf("東"))("Ersatzzeichen in Storno und Korrektur (#4418), wo keine Systemschrift 東 setzt", () => {
  it("Storno: alle Texte der Rechnung, Zeilenumbrüche bleiben", async () => {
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
    await expect(renderInvoicePdf(doc)).resolves.toBeDefined();
  });

  it("Korrektur: nur, was der Entwurf nicht ändern lässt (Nummer und Käufer der Rechnung); eigener Text scheitert wie sonst", async () => {
    const data = JSON.stringify(pdfData(beleg("korrektur")));
    expect(data).not.toMatch(/[東京]/);
    expect(data).toContain("2026-□");
    await expect(renderInvoiceDraftPdf(beleg("korrektur"))).resolves.toBeDefined();
    await expect(renderInvoicePdf(beleg("korrektur", { references: { buyerOrder: "PO-東" } }))).rejects.toThrow(/could not be displayed/);
  });

  it("Rechnung: ersetzt nichts, auch wenn sie eine andere ersetzt, außer deren Nummer", async () => {
    const { corrects, buyer } = beleg("rechnung");
    await expect(renderInvoicePdf({ ...sampleDocument(), buyer, ersatzzeichen: true })).rejects.toThrow(/could not be displayed/);
    await expect(renderInvoicePdf({ ...sampleDocument(), ...(corrects ? { corrects } : {}), ersatzzeichen: true })).resolves.toBeDefined();
  });

  it("ersetzt auch, was Typst nur auf manchem Rechner setzt, denn der zweite Versuch muss gelingen", async () => {
    const doc = beleg("storno", { corrects: { number: "PO-✧ v\u20d7", issueDate: "2026-09-30" } });
    expect(pdfData(doc).title).toContain("Stornorechnung");
    expect(JSON.stringify(pdfData(doc))).toContain("PO-□ □");
    await expect(renderInvoicePdf(doc)).resolves.toBeDefined();
  });

  it("im ersten Versuch bleibt alles stehen, denn die Schrift eines eigenen Layouts druckt es womöglich", async () => {
    const doc = beleg("storno", { ersatzzeichen: false });
    expect(JSON.stringify(pdfData(doc))).toContain("東京 GmbH");
    const fehler = await renderInvoicePdf(doc).catch((error: unknown) => error);
    expect(glypheFehlt(fehler)).toBe(true);
    expect(glypheFehlt(new Error("Rechnung 1 unvollständig"))).toBe(false);
  });

  it("das XML des Stornos nennt Rechnung und Käufer genau (BT-25, BT-44)", async () => {
    const { xml } = await buildEInvoice(beleg("storno"));
    expect(xml).toContain("2026-東");
    expect(xml).toContain("東京 GmbH");
    expect(xml).not.toContain("□");
  });

  it("lässt ein druckbares Storno unverändert", () => {
    const doc = { ...sampleDocument({ kind: "storno" }), ersatzzeichen: true };
    expect(JSON.stringify(pdfData(doc))).not.toContain("□");
  });
});
