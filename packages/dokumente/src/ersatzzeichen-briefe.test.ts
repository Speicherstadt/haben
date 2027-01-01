import { dunningAmounts } from "@haben/core";
import { describe, expect, it } from "vitest";
import { buildDunningDraftPdf, buildDunningPdf, type DunningDocument, dunningPdfData } from "./dunning.ts";
import { buildDeliveryNoteDraftPdf, buildDeliveryNotePdf, type DeliveryNoteDocument, deliveryNotePdfData } from "./order.ts";
import { buildOffeneRechnungenPdf, type OffeneRechnung, type OffeneRechnungenDocument, offeneRechnungenPdfData } from "./offene-rechnungen.ts";
import { buildRatenzahlungPdf, type RatenzahlungDocument, ratenzahlungPdfData } from "./ratenzahlung.ts";
import { sampleBuyer, sampleSeller } from "./samples.ts";
import { characterInPdf } from "./satz.ts";

/*
 * Briefe zu Rechnungen, deren festgeschriebene Texte das PDF nicht setzen kann (#4418): Im zweiten Versuch (ersatzzeichen)
 * steht dort □. Was sich am Kontakt oder im Formular ändern lässt, bleibt, wie es ist.
 */

const SYSTEMSCHRIFT_SETZT_ES = await characterInPdf("東");

/** Absender mit dem Konto der Rechnung, das auf einen früheren Firmennamen lautet */
const seller = { ...sampleSeller, bank: "京 Bank", kontoinhaber: "東京 Handel" };

const mahnung = (over: Partial<DunningDocument> = {}): DunningDocument => ({
  level: 1,
  date: "2026-10-16",
  dueDate: "2026-10-26",
  seller,
  buyer: { ...sampleBuyer, kundennummer: "K-東", ansprechpartner: { name: "京 Muster" } },
  invoice: { number: "2026-東", issueDate: "2026-09-02", dueDate: "2026-09-16" },
  payments: [{ date: "2026-10-01", amount: 1_000, via: "bank", text: "東京 GmbH", reversed: false }],
  amounts: dunningAmounts({ open: 119_000, dueDate: "2026-09-16", date: "2026-10-16", fee: 0, flatFee: false, interestRate: null }),
  paymentLink: { vorlage: "https://zahlen.example/{nummer}", text: "" },
  intro: "Bitte zahlen.",
  closing: "",
  ersatzzeichen: true,
  ...over,
});

const uebersicht = (over: Partial<OffeneRechnungenDocument> = {}): OffeneRechnungenDocument => {
  const rechnung: OffeneRechnung = {
    kind: "rechnung",
    number: "2026-東",
    issueDate: "2026-09-02",
    dueDate: "2026-09-16",
    currency: "EUR",
    gross: 119_000,
    open: 119_000,
    umgerechnet: false,
    ueberfaellig: false,
    paymentMethod: "ueberweisung",
    konto: { iban: "DE02120300000000202051", bank: "京 Bank", kontoinhaber: "東京 Handel" },
  };
  return {
    date: "2026-10-16",
    language: "de",
    seller: sampleSeller,
    buyer: sampleBuyer,
    rechnungen: [
      rechnung,
      { ...rechnung, number: "2026-035", factoring: { name: "京 Factoring", iban: "DE02120300000000202051", accountHolder: "京 Bank", notice: "" } },
      { ...rechnung, kind: "storno", number: "2026-036", zuRechnung: "2026-東", gross: -119_000, open: -119_000 },
    ],
    summen: [{ waehrung: "EUR", offen: 119_000 }],
    ersatzzeichen: true,
    ...over,
  };
};

const ratenzahlung = (over: Partial<RatenzahlungDocument> = {}): RatenzahlungDocument => ({
  date: "2026-10-16",
  language: "de",
  seller,
  buyer: { ...sampleBuyer, kundennummer: "K-東" },
  rechnung: { number: "2026-東", issueDate: "2026-09-02" },
  installments: [
    { dueDate: "2026-11-02", amount: 60_000 },
    { dueDate: "2026-12-01", amount: 59_000 },
  ],
  ersatzzeichen: true,
  ...over,
});

const lieferschein = (over: Partial<DeliveryNoteDocument> = {}): DeliveryNoteDocument => ({
  number: "LS-2026-001",
  reference: { kind: "rechnung", number: "2026-東", issueDate: "2026-09-02" },
  references: { buyerOrder: "PO-東" },
  date: "2026-10-16",
  deliveryDate: "2026-09-01",
  seller,
  buyer: { ...sampleBuyer, kundennummer: "K-東" },
  lines: [{ position: 1, description: "Dichtungssatz", quantity: 2000, unit: "Stk." }],
  ersatzzeichen: true,
  ...over,
});

describe("Ersatzzeichen in Briefen zu einer Rechnung (#4418)", () => {
  it("Mahnung: Nummer, Kundennummer, Ansprechpartner, Konto und Zahlungen; GiroCode und Zahlungslink nennen die Nummer genau", () => {
    const { qr, paymentLink, paymentLinkQr, ...texte } = dunningPdfData(mahnung());
    const genau = dunningPdfData(mahnung({ ersatzzeichen: false }));
    expect({ qr, paymentLink, paymentLinkQr }).toEqual({ qr: genau.qr, paymentLink: genau.paymentLink, paymentLinkQr: genau.paymentLinkQr });
    expect(qr).toContain("<svg");
    expect(paymentLink).toBe(`https://zahlen.example/${encodeURIComponent("2026-東")}`);
    expect(JSON.stringify(texte)).not.toMatch(/[東京]/);
    expect(texte).toMatchObject({
      reference: "zur Rechnung 2026-□ vom 02.09.2026",
      paymentDetails: { reference: "Rechnung 2026-□", accountHolder: "□□ Handel", bank: "□ Bank" },
      paymentHistory: [{ note: "□□ GmbH" }],
      invoices: [{ number: "2026-□" }],
    });
    expect(texte.meta).toContainEqual({ label: "Kundennummer", value: "K-□" });
    expect(texte.recipient).toContain("□ Muster");
  });

  it("Übersicht: Nummern, Konto, Bezug und Zahlungsempfänger einer Abtretung", () => {
    const data = offeneRechnungenPdfData(uebersicht());
    expect(JSON.stringify(data)).not.toMatch(/[東京]/);
    expect(data.rows.map((r) => r.label)).toEqual(["Rechnung 2026-□", "Rechnung 2026-035", "Stornorechnung 2026-036"]);
    expect(data.rows[1]!.hints.join()).toContain("□ Factoring");
    expect(data.rows[2]!.hints).toEqual(["Erstattung zu Rechnung 2026-□"]);
  });

  it.each(["Atelier ★ Nord", "Mu\u0308ller Handel"])("Übersicht: Der heutige Firmenname %j gilt nicht als fremder Kontoinhaber", (name) => {
    const [rechnung] = uebersicht().rechnungen;
    const rechnungen = [{ ...rechnung!, number: "2026-007", konto: { iban: sampleSeller.iban!, kontoinhaber: name } }];
    const blatt = (ersatzzeichen: boolean) => offeneRechnungenPdfData(uebersicht({ seller: { ...sampleSeller, name }, rechnungen, ersatzzeichen }));
    expect(blatt(true)).toEqual(blatt(false));
  });

  it("Ratenzahlung: Nummer, Kundennummer und Konto", () => {
    const data = ratenzahlungPdfData(ratenzahlung());
    expect(JSON.stringify(data)).not.toMatch(/[東京]/);
    expect(data.reference).toBe("zu Rechnung 2026-□");
  });

  it("Lieferschein: Nummer und Referenzen der Rechnung; der freie ohne Rechnung bleibt, wie er ist", () => {
    const data = deliveryNotePdfData(lieferschein());
    expect(JSON.stringify(data)).not.toMatch(/[東京]/);
    expect(data.meta.map((zeile) => zeile.value)).toEqual(expect.arrayContaining(["2026-□ (02.09.2026)", "PO-□", "K-□"]));
    const { reference: _rechnung, ...frei } = lieferschein();
    expect(deliveryNotePdfData(frei)).toEqual(deliveryNotePdfData({ ...frei, ersatzzeichen: false }));
  });

  it("im ersten Versuch bleibt alles stehen, denn die Schrift eines eigenen Layouts druckt es womöglich", () => {
    for (const data of [
      dunningPdfData(mahnung({ ersatzzeichen: false })),
      offeneRechnungenPdfData(uebersicht({ ersatzzeichen: false })),
      ratenzahlungPdfData(ratenzahlung({ ersatzzeichen: false })),
      deliveryNotePdfData(lieferschein({ ersatzzeichen: false })),
    ]) {
      expect(JSON.stringify(data)).toContain("2026-東");
      expect(JSON.stringify(data)).not.toContain("□");
    }
  });

  it("Name und Anschrift des Kontakts und der eigene Text bleiben, denn sie lassen sich ändern", () => {
    const buyer = { ...sampleBuyer, name: "東京 GmbH", strasse: "Weg 京" };
    for (const data of [
      dunningPdfData(mahnung({ buyer })),
      offeneRechnungenPdfData(uebersicht({ buyer })),
      ratenzahlungPdfData(ratenzahlung({ buyer })),
      deliveryNotePdfData(lieferschein({ buyer })),
    ])
      expect(data.recipient).toEqual(expect.arrayContaining(["東京 GmbH", "Weg 京"]));
    expect(dunningPdfData(mahnung({ intro: "Danke 東", closing: "Gruß 京" }))).toMatchObject({ intro: "Danke 東", closing: "Gruß 京" });
  });

  it.skipIf(SYSTEMSCHRIFT_SETZT_ES)("damit entsteht jedes PDF, ohne nicht, wo keine Systemschrift 東 setzt", async () => {
    for (const ersatzzeichen of [true, false])
      for (const setzen of [
        () => buildDunningPdf(mahnung({ ersatzzeichen })),
        () => buildDunningDraftPdf(mahnung({ ersatzzeichen })),
        () => buildOffeneRechnungenPdf(uebersicht({ ersatzzeichen })),
        () => buildRatenzahlungPdf(ratenzahlung({ ersatzzeichen })),
        () => buildDeliveryNotePdf(lieferschein({ ersatzzeichen })),
        () => buildDeliveryNoteDraftPdf(lieferschein({ ersatzzeichen })),
      ])
        if (ersatzzeichen) await expect(setzen()).resolves.toBeDefined();
        else await expect(setzen()).rejects.toThrow(/Haben kann das Zeichen/);
  });
});
