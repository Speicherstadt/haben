import { computeInvoice } from "@haben/core";
import { describe, expect, it } from "vitest";
import { belegDatenSchema } from "./layout-schema.ts";
import { quotePdfData, type QuoteDocument } from "./quote.ts";
import { sheetText } from "./sheet-text.ts";

const line = (position: number, unitPrice: number, recurring = false) => ({
  position,
  description: recurring ? "Pflege" : "Website",
  quantity: 1000,
  unit: "Psch." as const,
  unitPrice,
  taxRate: 1900 as const,
  net: unitPrice,
  ...(recurring ? { recurring } : {}),
});
const lines = [line(1, 240_000), line(2, 8900, true)];
const doc: QuoteDocument = {
  number: "AN-2026-001",
  issueDate: "2026-10-01",
  validUntil: "2026-10-31",
  seller: { name: "Agentur", strasse: "Weg 1", plz: "12345", ort: "Ort", land: "DE" } as QuoteDocument["seller"],
  buyer: { name: "Kunde", strasse: "Weg 2", plz: "12345", ort: "Ort", land: "DE" },
  lines,
  totals: computeInvoice([lines[0]!], "netto").totals,
  recurring: { interval: "P1M", totals: computeInvoice([lines[1]!], "netto").totals, minTermMonths: 12, noticePeriod: "P1M" },
};

describe("Angebot mit laufenden Positionen (#4218)", () => {
  it("zeigt Einmaliges und Laufendes mit getrennten Summen und eigener Steuer", () => {
    const data = quotePdfData(doc);
    expect(data.totals?.gross.value).toContain("2.856,00");
    expect(data.recurring).toMatchObject({ title: "Laufende Leistungen, monatlich", term: "Mindestlaufzeit 12 Monate, Kündigungsfrist 1 Monat" });
    expect(data.recurring?.gross.value).toContain("105,91");
    expect(data.recurring?.rows.map((row) => row.value).join()).toContain("16,91");
    expect(data.lines[1]).toMatchObject({ kindLabel: "Laufende Leistungen, monatlich" });
    expect(
      sheetText(data)
        .find((part) => part.part === "summen")
        ?.lines.join("\n"),
    ).toContain("Laufende Leistungen");
    expect(belegDatenSchema.shape.recurring.safeParse(data.recurring).success).toBe(true);
  });

  it("zeigt ohne Steuerausweis nur den Gesamtbetrag je Intervall (#4454)", () => {
    const free = lines.map((l) => ({ ...l, taxRate: 0 as const }));
    const data = quotePdfData({
      ...doc,
      taxTreatment: "kleinunternehmer",
      lines: free,
      totals: computeInvoice([free[0]!], "netto").totals,
      recurring: { ...doc.recurring!, totals: computeInvoice([free[1]!], "netto").totals },
    });
    expect(data.recurring?.rows).toEqual([]);
    expect(data.recurring?.gross.value).toContain("89,00");
    expect(belegDatenSchema.shape.recurring.safeParse(data.recurring).success).toBe(true);
  });

  it("zeigt ohne einmalige Positionen keine Angebotssumme über 0,00 €", () => {
    const data = quotePdfData({ ...doc, lines: [lines[1]!], totals: computeInvoice([], "netto").totals });
    expect(data.totals).toBeNull();
  });

  it("lässt Angebote ohne laufende Positionen unverändert", () => {
    const { recurring: _, ...ohne } = doc;
    expect(quotePdfData({ ...ohne, lines: [lines[0]!] }).recurring).toBeNull();
  });
});
