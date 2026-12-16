import { describe, expect, it } from "vitest";
import { legacyReferencedInvoiceId } from "./legacy-gutschrift-bezug.ts";

describe("legacyReferencedInvoiceId", () => {
  it("sevDesk: refSrcInvoice vor origin, nur Rechnungen", () => {
    expect(legacyReferencedInvoiceId("sevdesk", { refSrcInvoice: { id: "69", objectName: "Invoice" } })).toBe("invoice/69");
    expect(legacyReferencedInvoiceId("sevdesk", { origin: { id: "21", objectName: "Invoice" } })).toBe("invoice/21");
    expect(legacyReferencedInvoiceId("sevdesk", { origin: { id: "21", objectName: "Voucher" } })).toBeNull();
    expect(legacyReferencedInvoiceId("sevdesk", { refSrcInvoice: null, origin: null })).toBeNull();
  });

  it("Lexoffice: relatedVouchers vom Typ invoice", () => {
    const raw = {
      relatedVouchers: [
        { id: "q-1", voucherType: "quotation" },
        { id: "re-1", voucherType: "invoice" },
      ],
    };
    expect(legacyReferencedInvoiceId("lexoffice", raw)).toBe("re-1");
    expect(legacyReferencedInvoiceId("lexoffice", {})).toBeNull();
  });

  it("MOCO: reversed_invoice_id an der Stornorechnung", () => {
    expect(legacyReferencedInvoiceId("moco", { reversal: true, reversed_invoice_id: 101 })).toBe("moco/invoice/101");
    expect(legacyReferencedInvoiceId("moco", { reversal: false, reversed_invoice_id: null })).toBeNull();
  });

  it("andere Quellen ohne Bezug", () => {
    expect(legacyReferencedInvoiceId("fastbill", { refSrcInvoice: { id: "1" } })).toBeNull();
  });
});
