import { describe, expect, it } from "vitest";
import { pdfData } from "./pdf.ts";
import { sampleBuyer, sampleDocument } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";
import { validateForFormat } from "./validate.ts";
import { buildEInvoice } from "./xml.ts";

// #3657: Die Rechnung weist die Steuer des Verbrauchslands aus (§ 14a Abs. 2 UStG)

const spanien = { ...sampleBuyer, land: "ES", plz: "28001", ort: "Madrid", ustId: undefined };
/** Endpreis 121,00 € brutto an eine Privatperson in Spanien: 100,00 € netto, 21,00 € Steuer */
const lines = [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 12100, taxRate: 2100 }];
const oss = (change: Partial<InvoiceDocument> = {}): InvoiceDocument => ({
  ...sampleDocument({ buyer: spanien, lines: lines as never, taxTreatment: "oss_lieferung", priceMode: "brutto" }),
  issueDate: "2026-09-20",
  serviceFrom: "2026-09-20",
  serviceTo: "2026-09-20",
  foreignPlace: { country: "ES", noForeignVat: false },
  ...change,
});

describe("Rechnung im One-Stop-Shop", () => {
  it("zeigt auf dem PDF Satz und Steuer des Verbrauchslands, ohne Befreiungshinweis", () => {
    const data = pdfData(oss());
    expect(data.totals.included?.rows.map((row) => row.value.replace(/\s/g, " "))).toEqual(["100,00 €", "21,00 €"]);
    expect(data.lines[0]?.rate.replace(/\s/g, " ")).toBe("21 %");
    expect(data.taxNote).toBeNull();
  });

  it.each(["xrechnung-ubl", "xrechnung-cii"] as const)("schreibt %s mit Kategorie S und 21 %%, ohne Befreiungsgrund", async (format) => {
    const { xml } = await buildEInvoice(oss({ format }));
    expect(xml).toMatch(/>S</);
    expect(xml).toMatch(/>21(\.00)?</);
    expect(xml).not.toMatch(/VATEX|ExemptionReason/);
    // Kategorie S braucht die USt-IdNr. des Verkäufers (BR-S-02)
    expect(xml).toContain("DE123456789");
  });

  it("verlangt Land und Satz des Verbrauchslands, beim Storno nicht noch einmal", () => {
    const { foreignPlace: _ort, ...ohneLand } = oss();
    const frankreich = { foreignPlace: { country: "FR", noForeignVat: false } };
    expect(validateForFormat(oss())).toEqual([]);
    expect(validateForFormat(ohneLand)[0]).toContain("bitte das Land angeben");
    expect(validateForFormat(oss(frankreich))[0]).toContain("kein Umsatzsteuersatz in FR");
    expect(validateForFormat(oss({ ...frankreich, kind: "storno", corrects: { number: "2026-1", issueDate: "2026-09-20" } }))).toEqual([]);
  });

  it("lässt 21 % ohne One-Stop-Shop nicht durch", () => {
    expect(validateForFormat(sampleDocument({ lines: lines as never }))).toContain("Nur Steuersätze 19 %, 7 % und 0 % werden unterstützt");
  });
});
