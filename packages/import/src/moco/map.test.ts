import { legacyOpenAt } from "@haben/core";
import { describe, expect, it } from "vitest";
import { isMocoInvoiceImportable, isMocoOverpaid, mapMocoCompany, mapMocoInvoice, mapMocoOffer, mapMocoPerson, splitMocoAddress } from "./map.ts";
import type { MocoInvoice, MocoInvoicePayment } from "./types.ts";

// Erfundene Namen und Beträge; Feldnamen nach https://everii-group.github.io/mocoapp-api-docs/sections/invoices.html

function invoice(overrides: Partial<MocoInvoice> = {}): MocoInvoice {
  return {
    id: 101,
    customer_id: 7,
    identifier: "RE-100",
    date: "2026-03-31",
    due_date: "2026-04-14",
    service_period_from: "2026-03-01",
    service_period_to: "2026-03-31",
    status: "sent",
    reversed: false,
    reversal: false,
    title: "Betreuung März",
    recipient_address: "Muster GmbH\nHauptstraße 1\n12345 Musterstadt",
    currency: "EUR",
    net_total: 1000,
    tax: 19,
    gross_total: 1190,
    updated_at: "2026-05-02T08:00:00Z",
    ...overrides,
  };
}

const pay = (date: string, paid_total: string | number, id = 1): MocoInvoicePayment => ({ id, date, paid_total, invoice: { id: 101 } });

describe("splitMocoAddress", () => {
  it("teilt Name, Straße, Postleitzahl und Ort; der Name fällt weg, wenn er der Firma gleicht", () => {
    expect(splitMocoAddress("Muster GmbH\nHauptstraße 1\n12345 Musterstadt", "Muster GmbH")).toEqual({
      adresszusatz: "",
      strasse: "Hauptstraße 1",
      plz: "12345",
      ort: "Musterstadt",
    });
  });

  it("legt Zeilen zwischen Name und Straße als Adresszusatz ab und kennt „D-“ vor der Postleitzahl und den Strich als Trenner", () => {
    expect(splitMocoAddress("Muster GmbH\nz. Hd. Erika Beispiel\nAm Markt 3 | D-01234 Beispielort", "Muster")).toEqual({
      adresszusatz: "Muster GmbH, z. Hd. Erika Beispiel",
      strasse: "Am Markt 3",
      plz: "01234",
      ort: "Beispielort",
    });
  });

  it("lässt den Landesnamen am Ende weg", () => {
    expect(splitMocoAddress("Muster AG\nSeeweg 2\n8000 Zürich\nSchweiz", "Muster AG")).toMatchObject({ strasse: "Seeweg 2", plz: "8000", ort: "Zürich" });
  });

  it("lässt eine Adresse ohne erkennbare Postleitzahl ganz als Adresszusatz stehen", () => {
    expect(splitMocoAddress("Muster GmbH\nPostfach irgendwo", "Muster GmbH")).toEqual({ adresszusatz: "Postfach irgendwo", strasse: "", plz: "", ort: "" });
    expect(splitMocoAddress("Benny Beispiel", "Benny Beispiel")).toEqual({ adresszusatz: "", strasse: "", plz: "", ort: "" });
  });
});

describe("mapMocoCompany", () => {
  it("bildet einen Kunden ab, archiviert, mit Kundennummer, Land und USt-IdNr.", () => {
    const c = mapMocoCompany({
      id: 7,
      type: "customer",
      name: "Muster GmbH",
      identifier: "K0007",
      email: "rechnung@muster.example",
      phone: "+49 30 1234567",
      address: "Muster GmbH\nHauptstraße 1\n12345 Musterstadt",
      country_code: "de",
      vat_identifier: "DE123456789",
      active: false,
    });
    expect(c).toEqual({
      mocoId: "7",
      name: "Muster GmbH",
      isCustomer: true,
      isSupplier: false,
      kundennummer: "K0007",
      adresszusatz: "",
      strasse: "Hauptstraße 1",
      plz: "12345",
      ort: "Musterstadt",
      land: "DE",
      email: "rechnung@muster.example",
      telefon: "+49 30 1234567",
      ustId: "DE123456789",
      archived: true,
    });
  });

  it("führt einen Lieferanten ohne Kundennummer", () => {
    expect(mapMocoCompany({ id: 8, type: "supplier", name: "Lieferant", identifier: "L1" })).toMatchObject({
      isCustomer: false,
      isSupplier: true,
      kundennummer: null,
    });
  });
});

describe("mapMocoPerson", () => {
  it("nimmt Name, E-Mail, Telefon und Position; ohne Firma oder Namen keine Person", () => {
    expect(
      mapMocoPerson({
        id: 1,
        firstname: "Erika",
        lastname: "Beispiel",
        work_email: "e@muster.example",
        mobile_phone: "0170 1234567",
        job_position: "Einkauf",
        company: { id: 7 },
      }),
    ).toEqual({ companyId: "7", name: "Erika Beispiel", email: "e@muster.example", telefon: "0170 1234567", funktion: "Einkauf" });
    expect(mapMocoPerson({ id: 2, firstname: "Erika", lastname: "Beispiel", company: null })).toBeNull();
    expect(mapMocoPerson({ id: 3, company: { id: 7 } })).toBeNull();
  });
});

describe("mapMocoInvoice", () => {
  it("übernimmt Kopf, Steuersatz und Leistungszeitraum; ohne Zahlung offen", () => {
    const { voucher, payment } = mapMocoInvoice(invoice());
    expect(voucher).toMatchObject({
      lexofficeId: "moco/invoice/101",
      type: "invoice",
      number: "RE-100",
      date: "2026-03-31",
      dueDate: "2026-04-14",
      serviceFrom: "2026-03-01",
      serviceTo: "2026-03-31",
      status: "sent",
      contactLexofficeId: "7",
      contactName: "Muster GmbH",
      net: 100000,
      tax: 19000,
      gross: 119000,
      taxes: [{ rate: 1900, net: 100000, tax: 19000 }],
      remark: "Betreuung März",
    });
    expect(payment).toEqual({ status: "open", openAmount: 119000, paidDate: null, items: [] });
  });

  it("rechnet Teilzahlungen (Betrag als Text) und volle Zahlung", () => {
    expect(mapMocoInvoice(invoice({ status: "partially_paid" }), [pay("2026-04-20", "190.00")]).payment).toEqual({
      status: "partlyPaid",
      openAmount: 100000,
      paidDate: null,
      items: [{ type: "payment", date: "2026-04-20", amount: 19000, account: null }],
    });
    const paid = mapMocoInvoice(invoice({ status: "paid" }), [pay("2026-04-20", 1000, 2), pay("2026-04-10", 190, 1)]);
    expect(paid.voucher.status).toBe("paid");
    expect(paid.payment).toMatchObject({ status: "balanced", openAmount: 0, paidDate: "2026-04-20" });
    expect(paid.payment.items.map((i) => i.date)).toEqual(["2026-04-10", "2026-04-20"]);
  });

  it("erkennt eine Überzahlung", () => {
    const { voucher, payment } = mapMocoInvoice(invoice({ status: "paid" }), [pay("2026-04-10", 1190), pay("2026-04-11", 1190, 2)]);
    expect(payment.openAmount).toBe(0);
    expect(isMocoOverpaid(voucher.gross, payment)).toBe(true);
    expect(isMocoOverpaid(voucher.gross, mapMocoInvoice(invoice(), [pay("2026-04-10", 1190)]).payment)).toBe(false);
  });

  it("gleicht Storno und stornierte Rechnung ohne Zahlung aus; das Storno ist eine Gutschrift", () => {
    const storno = mapMocoInvoice(
      invoice({ id: 102, identifier: "RE-101", status: "ignored", reversal: true, reversed_invoice_id: 101, net_total: -1000, gross_total: -1190 }),
    );
    expect(storno.voucher).toMatchObject({ type: "creditnote", status: "voided", gross: -119000, tax: -19000, dueDate: null });
    expect(storno.payment).toEqual({ status: "balanced", openAmount: 0, paidDate: null, items: [] });
    const original = mapMocoInvoice(invoice({ status: "ignored", reversed: true, reversal_invoice_id: 102 }), [pay("2026-04-10", 100)]);
    expect(original.voucher.status).toBe("voided");
    expect(original.payment.items).toEqual([{ type: "storniert", date: "2026-04-10", amount: 10000, account: null }]);
  });

  it("bucht eine ignorierte Rechnung ohne Storno aus: gezahlter Teil zählt, der Rest ist Forderungsverlust", () => {
    const { voucher, payment } = mapMocoInvoice(invoice({ status: "ignored" }), [pay("2026-04-10", 1000)]);
    expect(voucher.status).toBe("ausgebucht");
    expect(payment).toEqual({
      status: "balanced",
      openAmount: 0,
      paidDate: null,
      items: [
        { type: "payment", date: "2026-04-10", amount: 100000, account: null },
        { type: "irrecoverableReceivable", date: "2026-03-31", amount: 19000, account: null },
      ],
    });
  });

  it("bucht den Rest einer ausgebuchten Rechnung zum Rechnungsdatum aus, unabhängig von updated_at", () => {
    const { voucher, payment } = mapMocoInvoice(invoice({ status: "ignored", updated_at: "2027-11-30T10:00:00Z" }), [pay("2026-04-10", 190)]);
    expect(legacyOpenAt({ gross: voucher.gross, status: voucher.status, payment }, "2026-12-31")).toMatchObject({ open: 0, issue: null });
    // Am Stichtag vor der Zahlung ist nur sie offen; sie kam danach wirklich noch
    expect(legacyOpenAt({ gross: voucher.gross, status: voucher.status, payment }, "2026-03-31").open).toBe(19000);
  });

  it("führt Zahlung und Ausbuchung einer negativen Rechnung mit negativem Vorzeichen", () => {
    const erstattet = mapMocoInvoice(invoice({ net_total: -100, gross_total: -119, status: "paid" }), [pay("2026-04-10", 119)]);
    expect(erstattet.voucher).toMatchObject({ type: "creditnote", gross: -11900 });
    expect(erstattet.payment).toMatchObject({ status: "balanced", openAmount: 0, items: [{ type: "payment", amount: -11900 }] });
    const ausgebucht = mapMocoInvoice(invoice({ net_total: -100, gross_total: -119, status: "ignored" }), [pay("2026-04-10", 19)]);
    expect(ausgebucht.payment.items).toEqual([
      { type: "payment", date: "2026-04-10", amount: -1900, account: null },
      { type: "irrecoverableReceivable", date: "2026-03-31", amount: -10000, account: null },
    ]);
  });

  it("nimmt keine Entwürfe und keine Rechnung ohne Nummer", () => {
    expect(isMocoInvoiceImportable(invoice())).toBe(true);
    expect(isMocoInvoiceImportable(invoice({ status: "draft" }))).toBe(false);
    expect(isMocoInvoiceImportable(invoice({ identifier: null }))).toBe(false);
  });

  it("lehnt eine Rechnung ohne Datum ab", () => {
    expect(() => mapMocoInvoice(invoice({ date: null }))).toThrow("kein Rechnungsdatum");
  });
});

describe("mapMocoOffer", () => {
  it("bildet ein Angebot ab, auch ohne Firma", () => {
    expect(
      mapMocoOffer({
        id: 5,
        identifier: "AN-5",
        date: "2026-02-01",
        status: "accepted",
        currency: "EUR",
        net_total: 100,
        gross_total: 119,
        company: { id: 7, name: "Muster GmbH" },
      }),
    ).toMatchObject({
      externalId: "moco/offer/5",
      kind: "AN",
      number: "AN-5",
      status: "accepted",
      companyId: "7",
      contactName: "Muster GmbH",
      net: 10000,
      tax: 1900,
      gross: 11900,
    });
    expect(mapMocoOffer({ id: 6, identifier: "AN-6", date: "2026-02-01", recipient_address: "Interessent Beispiel\nWeg 1" })).toMatchObject({
      companyId: null,
      contactName: "Interessent Beispiel",
    });
    expect(mapMocoOffer({ id: 7, date: null })).toBeNull();
  });
});
