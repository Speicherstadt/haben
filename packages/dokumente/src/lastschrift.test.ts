import { describe, expect, it } from "vitest";
import { perLastschrift } from "./lastschrift.ts";

const cii = (code: string) => `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">
  <rsm:SupplyChainTradeTransaction><ram:ApplicableHeaderTradeSettlement>
    <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${code}</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>
  </ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

const ubl = (code: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cac:PaymentMeans><cbc:PaymentMeansCode>${code}</cbc:PaymentMeansCode></cac:PaymentMeans>
</Invoice>`;

describe("Zahlungsart der E-Rechnung (BT-81)", () => {
  it("erkennt die Lastschrift in CII und UBL", () => {
    for (const code of ["49", "59"]) {
      expect(perLastschrift(cii(code))).toBe(true);
      expect(perLastschrift(ubl(code))).toBe(true);
    }
  });

  it("nicht bei Überweisung", () => {
    for (const code of ["30", "58"]) {
      expect(perLastschrift(cii(code))).toBe(false);
      expect(perLastschrift(ubl(code))).toBe(false);
    }
  });
});
