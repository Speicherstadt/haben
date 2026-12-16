import { readEInvoice } from "@speicherstadt/einvoice/read-pdf";
import { UNITS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { euBuyer, mixedRateLines, sampleDocument } from "./samples.ts";
import type { InvoiceFormat, InvoiceKind } from "./types.ts";
import { buildEInvoice } from "./xml.ts";

/* Was Haben schreibt, liest @speicherstadt/einvoice/read-pdf wieder so, wie es im Dokument steht (Beleg-Upload eigener Rechnungen) */

const byRate = <T extends { rate: number }>(taxes: T[]) => [...taxes].sort((a, b) => b.rate - a.rate);

describe("eigene E-Rechnungen zurücklesen", () => {
  const cases: { kind: InvoiceKind; format: InvoiceFormat; mixed: boolean }[] = [
    { kind: "rechnung", format: "zugferd", mixed: false },
    { kind: "rechnung", format: "xrechnung-cii", mixed: true },
    { kind: "rechnung", format: "xrechnung-ubl", mixed: true },
    { kind: "storno", format: "zugferd", mixed: true },
    { kind: "storno", format: "xrechnung-cii", mixed: false },
    { kind: "storno", format: "xrechnung-ubl", mixed: true },
    { kind: "korrektur", format: "zugferd", mixed: false },
    { kind: "korrektur", format: "xrechnung-ubl", mixed: false },
  ];

  it.each(cases)("$kind als $format (gemischte Sätze: $mixed)", async ({ kind, format, mixed }) => {
    const doc = sampleDocument({ kind, format, lines: mixed ? mixedRateLines : undefined });
    const { xml, pdf } = await buildEInvoice(doc);
    const read =
      format === "zugferd"
        ? await readEInvoice({ bytes: pdf, mimeType: "application/pdf", filename: `${doc.number}.pdf` })
        : await readEInvoice({ bytes: Buffer.from(xml), mimeType: "application/xml", filename: `${doc.number}.xml` });
    expect(read).not.toBeNull();
    const { invoice, source } = read!;
    expect(read!.xml).toBe(xml);
    expect(source).toBe(format === "zugferd" ? "zugferd" : "xrechnung");
    expect(invoice.syntax).toBe(format === "xrechnung-ubl" ? "ubl" : "cii");
    expect(invoice.typeCode).toBe(kind === "rechnung" ? "380" : "381");
    expect(invoice.isCreditNote).toBe(kind !== "rechnung");
    // Gutschriften schreiben wir ohne Fälligkeit und Bankverbindung
    const credit = kind !== "rechnung";
    const iban = credit ? undefined : doc.seller.iban;
    expect(invoice).toMatchObject({
      number: doc.number,
      issueDate: doc.issueDate,
      dueDate: credit ? undefined : doc.dueDate,
      currency: "EUR",
      serviceFrom: doc.serviceFrom,
      serviceTo: doc.serviceTo,
      net: doc.totals.net,
      tax: doc.totals.tax,
      gross: doc.totals.gross,
      duePayable: doc.totals.gross,
      iban,
    });
    expect(invoice.seller).toMatchObject({
      name: doc.seller.name,
      vatId: doc.seller.ustId,
      taxNumber: doc.seller.steuernummer,
      street: doc.seller.strasse,
      postalCode: doc.seller.plz,
      city: doc.seller.ort,
      country: doc.seller.land,
      email: doc.seller.email,
      iban,
    });
    // Käufer mit USt-IdNr. (BT-44, BT-48): für die Erkennung eigener Rechnungen beim Beleg-Upload
    expect(invoice.buyer).toEqual({ name: doc.buyer.name, vatId: doc.buyer.ustId });
    expect(byRate(invoice.taxes).map(({ rate, base, tax }) => ({ rate, base, tax }))).toEqual(byRate(doc.totals.taxes));
    expect(invoice.taxes.every((t) => t.category === "S")).toBe(true);
    expect(invoice.lines.map((l) => ({ ...l, quantity: Math.abs(l.quantity) }))).toEqual(
      doc.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitCode: UNITS[l.unit as keyof typeof UNITS],
        net: l.net,
        taxRate: l.taxRate,
      })),
    );
    if (credit) expect(invoice.gross).toBeLessThan(0);
    // Vorausgegangene Rechnung (BT-25, BT-26): Storno und Korrektur nennen die Rechnung, die sie ändern (#1900)
    expect(invoice.precedingInvoices).toEqual(doc.corrects ? [{ number: doc.corrects.number, issueDate: doc.corrects.issueDate }] : undefined);
  });
});

describe("Käufer mit USt-IdNr. zurücklesen (BT-48)", () => {
  it.each(["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const)("%s", async (format) => {
    const doc = sampleDocument({ format, buyer: euBuyer });
    const { xml } = await buildEInvoice(doc);
    const read = await readEInvoice({ bytes: Buffer.from(xml), mimeType: "application/xml", filename: "rechnung.xml" });
    expect(read!.invoice.buyer).toEqual({ name: euBuyer.name, vatId: euBuyer.ustId });
  });
});
