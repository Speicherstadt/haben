import { describe, expect, it } from "vitest";
import { pdfData } from "./pdf.ts";
import { quotePdfData } from "./quote.ts";
import { confirmationPdfData, deliveryNotePdfData } from "./order.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import type { DeliveryAddress, InvoiceFormat } from "./types.ts";
import { buildEInvoice } from "./xml.ts";

// Abweichende Lieferanschrift am Beleg (#913) nach EN 16931-1: BT-70 „Deliver to party name“ und BG-15 „Deliver to
// address“ (BT-75 bis BT-80). Syntax: UBL cac:Delivery/cac:DeliveryParty/cac:PartyName/cbc:Name und
// cac:Delivery/cac:DeliveryLocation/cac:Address; CII ram:ApplicableHeaderTradeDelivery/ram:ShipToTradeParty mit ram:Name
// und ram:PostalTradeAddress. XRechnung verlangt in BG-15 Ort und PLZ (BR-DE-10, BR-DE-11), BR-57 das Land.

const lager: DeliveryAddress = { name: "Händler Nord GmbH, Lager Süd", adresszusatz: "Tor 3", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
const FORMATS: InvoiceFormat[] = ["zugferd", "xrechnung-cii", "xrechnung-ubl"];
const zeile = { label: "Lieferanschrift", value: "Händler Nord GmbH, Lager Süd, Tor 3, Lagerweg 7, 80331 München", group: "referenz" };

describe("Lieferanschrift in der E-Rechnung", () => {
  it.each(["zugferd", "xrechnung-cii"] as const)("schreibt BT-70 und BG-15 in ram:ShipToTradeParty (%s)", async (format) => {
    const { xml } = await buildEInvoice({ ...sampleDocument({ format }), deliveryAddress: lager });
    const party = xml.match(/<ram:ShipToTradeParty>([\s\S]*?)<\/ram:ShipToTradeParty>/)?.[1] ?? "";
    expect(party).toMatch(
      /^\s*<ram:Name>Händler Nord GmbH, Lager Süd<\/ram:Name>\s*<ram:PostalTradeAddress>\s*<ram:PostcodeCode>80331<\/ram:PostcodeCode>\s*<ram:LineOne>Lagerweg 7<\/ram:LineOne>\s*<ram:LineTwo>Tor 3<\/ram:LineTwo>\s*<ram:CityName>München<\/ram:CityName>\s*<ram:CountryID>DE<\/ram:CountryID>/,
    );
    // Die Anschrift des Käufers bleibt, wo sie ist
    expect(xml).toContain(`<ram:LineOne>${sampleBuyer.strasse}</ram:LineOne>`);
  });

  it("schreibt BT-70 und BG-15 ins UBL, nach dem Lieferdatum", async () => {
    const doc = { ...sampleDocument({ format: "xrechnung-ubl" }), serviceFrom: "2026-09-30", serviceTo: "2026-09-30", deliveryAddress: lager };
    const { xml } = await buildEInvoice(doc);
    expect(xml).toMatch(
      /<cac:Delivery>\s*<cbc:ActualDeliveryDate>2026-09-30<\/cbc:ActualDeliveryDate>\s*<cac:DeliveryLocation>\s*<cac:Address>\s*<cbc:StreetName>Lagerweg 7<\/cbc:StreetName>\s*<cbc:AdditionalStreetName>Tor 3<\/cbc:AdditionalStreetName>\s*<cbc:CityName>München<\/cbc:CityName>\s*<cbc:PostalZone>80331<\/cbc:PostalZone>\s*<cac:Country>\s*<cbc:IdentificationCode>DE<\/cbc:IdentificationCode>\s*<\/cac:Country>\s*<\/cac:Address>\s*<\/cac:DeliveryLocation>\s*<cac:DeliveryParty>\s*<cac:PartyName>\s*<cbc:Name>Händler Nord GmbH, Lager Süd<\/cbc:Name>\s*<\/cac:PartyName>\s*<\/cac:DeliveryParty>\s*<\/cac:Delivery>/,
    );
  });

  it("nimmt das Land der Lieferanschrift als Lieferland (BT-80), nicht das des Käufers", async () => {
    const doc = { ...sampleDocument({ format: "xrechnung-cii" }), deliveryAddress: { ...lager, plz: "1000", ort: "Bruxelles", land: "BE" } };
    const { xml } = await buildEInvoice(doc);
    expect(xml.match(/<ram:ShipToTradeParty>[\s\S]*?<\/ram:ShipToTradeParty>/)?.[0]).toContain("<ram:CountryID>BE</ram:CountryID>");
  });

  it.each(FORMATS)("schreibt ohne Lieferanschrift keinen Empfänger der Lieferung (%s)", async (format) => {
    const { xml } = await buildEInvoice(sampleDocument({ format }));
    expect(xml).not.toContain("DeliveryParty");
    expect(xml).not.toMatch(/<ram:ShipToTradeParty>\s*<ram:Name>/);
  });
});

describe("Lieferanschrift im PDF", () => {
  const quote = {
    number: "AN-2026-007",
    issueDate: "2026-09-01",
    validUntil: "2026-10-01",
    seller: sampleSeller,
    buyer: sampleBuyer,
    lines: sampleDocument().lines,
    totals: sampleDocument().totals,
    deliveryAddress: lager,
  };

  it("steht als Zeile im Kopfblock und als Block für eigene Layouts, auf Rechnung, Angebot und Auftragsbestätigung", () => {
    const invoice = pdfData({ ...sampleDocument(), deliveryAddress: lager });
    expect(invoice.meta).toContainEqual(zeile);
    expect(invoice.deliveryAddress).toEqual({
      label: "Lieferanschrift",
      lines: ["Händler Nord GmbH, Lager Süd", "Tor 3", "Lagerweg 7", "80331 München"],
    });
    expect(quotePdfData(quote).meta).toContainEqual(zeile);
    expect(quotePdfData(quote).deliveryAddress?.lines[0]).toBe("Händler Nord GmbH, Lager Süd");
    expect(confirmationPdfData(quote, "2026-09-05").meta).toContainEqual(zeile);
  });

  it("steht auf dem Lieferschein, im Ausland mit Land und auf Englisch", () => {
    const data = deliveryNotePdfData({
      reference: { kind: "rechnung", number: "2026-034", issueDate: "2026-10-02" },
      deliveryDate: "2026-09-30",
      date: "2026-10-02",
      seller: sampleSeller,
      buyer: sampleBuyer,
      lines: sampleDocument().lines,
      language: "en",
      deliveryAddress: { name: "Nord Warehouse", strasse: "Rue de la Loi 1", plz: "1000", ort: "Bruxelles", land: "BE" },
    });
    expect(data.meta).toContainEqual({ label: "Delivery address", value: "Nord Warehouse, Rue de la Loi 1, 1000 Bruxelles, BELGIUM", group: "referenz" });
  });

  it("fehlt ohne abweichende Lieferanschrift", () => {
    const data = pdfData(sampleDocument());
    expect(data.deliveryAddress).toBeNull();
    expect(data.meta.map((m) => m.label)).not.toContain("Lieferanschrift");
  });
});
