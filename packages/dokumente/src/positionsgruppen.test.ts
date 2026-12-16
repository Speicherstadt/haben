import type { InvoiceLineInput } from "@haben/core";
import { describe, expect, it } from "vitest";
import { texts } from "./i18n.ts";
import { confirmationPdfData, deliveryNotePdfData } from "./order.ts";
import { pdfData } from "./pdf.ts";
import { type QuoteDocument, quotePdfData } from "./quote.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import type { InvoiceFormat } from "./types.ts";
import { buildEInvoice } from "./xml.ts";

// Gegliederte Nummern (#2259): 1 Anfahrt | 2 Website: 2.1, 2.2 mit Zwischensumme | 3 Reisekosten | 4 Hosting: 4.1

const geld = (cents: number) => texts("de").money(cents);
const zeile = (description: string, unitPrice: number): InvoiceLineInput => ({ description, quantity: 1000, unit: "Std.", unitPrice, taxRate: 1900 });
const positionen = [zeile("Anfahrt", 8_000), zeile("Konzept", 80_000), zeile("Design", 130_000), zeile("Reisekosten", 12_000), zeile("Server", 30_000)];

function mitGruppen<T extends { lines: ReturnType<typeof sampleDocument>["lines"] }>(doc: T, groupedNumbering?: boolean): T {
  return {
    ...doc,
    ...(groupedNumbering === undefined ? {} : { groupedNumbering }),
    lines: doc.lines.map((line, i) => ({
      ...line,
      ...(i === 1 ? { heading: "Website" } : {}),
      ...(i === 2 ? { subtotalAfter: true } : {}),
      ...(i === 4 ? { heading: "Hosting" } : {}),
    })),
  };
}

const rechnung = (format: InvoiceFormat = "zugferd") => sampleDocument({ lines: positionen, format });

describe("Blatt", () => {
  it("nummeriert ohne Schalter durch und lässt die Überschriften, wie sie sind", () => {
    const { lines } = pdfData(mitGruppen(rechnung()));
    expect(lines.map((l) => l.pos)).toEqual(["1", "2", "3", "4", "5"]);
    expect(lines.map((l) => l.heading)).toEqual([undefined, "Website", undefined, undefined, "Hosting"]);
    // Zwischensumme wie bisher seit der ersten Position: 80 + 800 + 1.300
    expect(lines[2]!.subtotal?.value).toBe(geld(218_000));
  });

  it("nummeriert gegliedert, mit der Nummer der Gruppe vor ihrer Überschrift und ihrer Zwischensumme ab der Überschrift", () => {
    const { lines } = pdfData(mitGruppen(rechnung(), true));
    expect(lines.map((l) => l.pos)).toEqual(["1", "2.1", "2.2", "3", "4.1"]);
    expect(lines.map((l) => l.heading)).toEqual([undefined, "2. Website", undefined, undefined, "4. Hosting"]);
    expect(lines[2]!.subtotal?.value).toBe("2.100,00 €");
  });

  it("gilt im Angebot, in der Auftragsbestätigung und auf dem Lieferschein", () => {
    const doc = mitGruppen(rechnung(), true);
    const angebot: QuoteDocument = {
      number: "AN-2026-007",
      issueDate: "2026-09-01",
      validUntil: "2026-10-01",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines: doc.lines,
      totals: doc.totals,
      groupedNumbering: true,
    };
    const erwartet = ["1", "2.1", "2.2", "3", "4.1"];
    expect(quotePdfData(angebot).lines.map((l) => l.pos)).toEqual(erwartet);
    expect(confirmationPdfData(angebot, "2026-09-05").lines.map((l) => l.pos)).toEqual(erwartet);
    const lieferschein = deliveryNotePdfData({
      reference: { kind: "angebot", number: "AN-2026-007", issueDate: "2026-09-01" },
      deliveryDate: "2026-10-01",
      date: "2026-10-01",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines: doc.lines,
      groupedNumbering: true,
    });
    expect(lieferschein.lines.map((l) => l.pos)).toEqual(erwartet);
    expect(lieferschein.lines[1]!.heading).toBe("2. Website");
  });

  it("hängt im Angebot den Buchstaben der Alternative an und zählt die Gruppe ohne Alternativen", () => {
    const doc = mitGruppen(rechnung(), true);
    // 1 Anfahrt, 1a Alternative dazu, dann die Gruppe Website: „2. Website“, nicht „3.“
    const lines = doc.lines.map((line, i) => (i === 1 ? { ...line, heading: undefined, kind: "alternative" as const } : line));
    lines[2] = { ...lines[2]!, heading: "Website" };
    const angebot: QuoteDocument = {
      number: "AN-2026-008",
      issueDate: "2026-09-01",
      validUntil: "2026-10-01",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines,
      totals: doc.totals,
      groupedNumbering: true,
    };
    const blatt = quotePdfData(angebot).lines;
    expect(blatt.map((l) => l.pos)).toEqual(["1", "1a", "2.1", "3", "4.1"]);
    expect(blatt[2]!.heading).toBe("2. Website");
  });

  it("stellt den Abzug einer Schlussrechnung auf die oberste Ebene, auch hinter der offenen Gruppe Hosting", async () => {
    const abzug: InvoiceLineInput = { description: "Abschlagsrechnung RE-2026-001", quantity: 1000, unit: "Psch.", unitPrice: -50_000, taxRate: 1900 };
    const basis = sampleDocument({ lines: [...positionen, abzug] });
    const doc = mitGruppen({ ...basis, lines: basis.lines.map((l, i) => (i === 5 ? { ...l, deductionOf: "abschlag-1" } : l)) }, true);
    expect(pdfData(doc).lines.map((l) => l.pos)).toEqual(["1", "2.1", "2.2", "3", "4.1", "5"]);
    const { xml } = await buildEInvoice(doc);
    expect([...xml.matchAll(/<ram:LineID>([^<]+)<\/ram:LineID>/g)].map((m) => m[1]).at(-1)).toBe("5");
  });

  it("Review: eine Überschrift an einer Alternative setzt die Zwischensumme der Gruppe ihrer Hauptposition nicht auf null", () => {
    // 1 Anfahrt | Gruppe 2 Website: 2.1 Konzept, 2.1a Design (Alternative mit eigener Überschrift) und Zwischensumme | 3 Reisekosten
    const doc = sampleDocument({ lines: positionen.slice(0, 4) });
    const lines = doc.lines.map((line, i) =>
      i === 1 ? { ...line, heading: "Website" } : i === 2 ? { ...line, heading: "Premium", kind: "alternative" as const, subtotalAfter: true } : line,
    );
    const angebot: QuoteDocument = {
      number: "AN-2026-009",
      issueDate: "2026-09-01",
      validUntil: "2026-10-01",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines,
      totals: doc.totals,
      groupedNumbering: true,
    };
    const blatt = quotePdfData(angebot).lines;
    // Die Nummern sagen: Die Alternative gehört zur Gruppe 2, ihre Zwischensumme schließt sie
    expect(blatt.map((l) => l.pos)).toEqual(["1", "2.1", "2.1a", "3"]);
    // Zur Summe zählt in der Gruppe nur die Hauptposition Konzept (800 €), nicht 0 €
    expect(blatt[2]!.subtotal?.value).toBe(geld(80_000));
    // Nur die Gruppenüberschrift trägt die Gruppennummer, nicht die Überschrift an der Alternative
    expect(blatt[1]!.heading).toBe("2. Website");
    expect(blatt[2]!.heading).toBe("Premium");
  });

  it("bleibt ohne Überschriften mit Schalter dasselbe wie ohne", () => {
    expect(pdfData({ ...rechnung(), groupedNumbering: true })).toEqual(pdfData(rechnung()));
  });
});

describe("E-Rechnung", () => {
  const formate = ["zugferd", "xrechnung-cii", "xrechnung-ubl"] as InvoiceFormat[];

  it.each(formate)("nennt die gegliederten Nummern als Positionsnummer BT-126 (%s)", async (format) => {
    const { xml } = await buildEInvoice(mitGruppen(rechnung(format), true));
    const muster = format === "xrechnung-ubl" ? /<cac:InvoiceLine>\s*<cbc:ID>([^<]+)</g : /<ram:LineID>([^<]+)<\/ram:LineID>/g;
    const lineIds = [...xml.matchAll(muster)].map((m) => m[1]);
    expect(lineIds).toEqual(["1", "2.1", "2.2", "3", "4.1"]);
  });

  it.each(formate)("bleibt ohne Schalter, wie es war (%s)", async (format) => {
    const doc = mitGruppen(rechnung(format));
    expect((await buildEInvoice({ ...doc, groupedNumbering: false })).xml).toBe((await buildEInvoice(doc)).xml);
  });
});
