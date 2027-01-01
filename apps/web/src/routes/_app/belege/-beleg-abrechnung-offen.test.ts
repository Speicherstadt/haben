import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { lautBelegAus } from "../../../server/modules/belege/laut-beleg.ts";
import { toFields, type Extraction } from "../../../server/modules/belege/extraction-schema.ts";
import { type DocumentFields, type DocumentRows, useDocumentRows } from "./-beleg-felder.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/*
 * Ausgelesene Abrechnung über einen Zeitraum ohne Verhältnis der Kosten (#3005): Der Beleg trägt nur die Differenz als Gesamt,
 * das Formular hält an, bis sie je Steuersatz eingetragen ist. Alle Beträge sind erfunden.
 */

const container = {
  ...{ nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml" },
  ...{ addEventListener: () => {}, removeEventListener: () => {} },
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;

const antwort = (abrechnung: Extraction["abrechnung"], brutto: string): Extraction => ({
  ...{ lieferant: "Beispiel Hausverwaltung", lieferantUstId: null, empfaenger: null, empfaengerUstId: null, rechnungsnummer: "AW-1" },
  ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "miete" as const, hinweis: null },
  betraege: [
    { steuersatz: "19", netto: "-20.00", steuer: "-3.80", vorzeichen: "minus" },
    { steuersatz: "7", netto: "100.00", steuer: "7.00", vorzeichen: "plus" },
  ],
  ...{ brutto, positionen: null, abrechnung },
});

const f = {
  ...{ supplierName: "Beispiel Hausverwaltung", supplierUstId: "", supplierContactId: null, invoiceNumber: "AW-1", note: "" },
  ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null, paidAt: "" },
  ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
  ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
} as unknown as DocumentFields;

/** Gibt den Zustand der Positionen nach außen, wie das Formular ihn nach dem Laden hat */
function Probe({ data, melden }: { data: Detail; melden: (rows: DocumentRows) => void }) {
  melden(useDocumentRows(data, true));
  return null;
}

async function oeffnen(gelesen: Extraction) {
  const felder = toFields(gelesen);
  const data = {
    document: {
      ...{ vorsteuerAbzug: true, abrechnung: felder.abrechnung, gross: 0, statedGross: felder.statedGross, currency: "EUR" },
      ...{ reverseCharge: felder.reverseCharge, extractedBy: "ki", status: "neu" },
    },
    // Ohne Beträge schreibt die Auslesung eine Position ohne Betrag mit der gelesenen Kategorie
    positionen: [{ category: "miete", ownAccountId: null, description: "", taxRate: 1900, net: 0, tax: 0, originalNet: null }],
    ...{ amounts: felder.amounts, lautBeleg: lautBelegAus(felder), issues: [{ text: "Beträge fehlen" }] },
    ...{ privatanteilAmBeleg: false, kleinunternehmer: false, kleinunternehmerStand: { aenderungen: [], aktuell: false }, ohneVorsteuerabzug: false },
  } as unknown as Detail;
  const melden = vi.fn<(rows: DocumentRows) => void>();
  const root = createRoot(container);
  await act(async () => root.render(createElement(Probe, { data, melden })));
  await act(async () => root.unmount());
  return { data, rows: melden.mock.lastCall![0] };
}

const position = (taxRate: number, net: number, tax: number) =>
  positionenAusDetail(
    [{ category: "miete", ownAccountId: null, description: "", taxRate, net, tax, originalNet: null }],
    [{ taxRate, net, tax, originalNet: null, originalTax: null }],
    false,
    "brutto",
  )[0]!;

describe.each([
  { name: "Nachzahlung 33,20 €", abrechnung: { aufwand: "83.20", zahlungen: ["50.00"], saldo: "33.20" }, brutto: "33.20", sieben: [5_327, 373], gesamt: 3_320 },
  { name: "Guthaben 16,80 €", abrechnung: { aufwand: "83.20", zahlungen: ["100.00"], saldo: "16.80" }, brutto: "16.80", sieben: [654, 46], gesamt: -1_680 },
] as const)("Abrechnung ohne Verhältnis der Kosten im Formular: $name", ({ abrechnung, brutto, sieben, gesamt }) => {
  // Guthaben: 100,00 € Vorauszahlung zu 7 % = 93,46 € + 6,54 €; es bleiben 6,54 € + 0,46 € = 7,00 € und −23,80 €
  it("öffnet unverändert, hält ohne und mit halber Eingabe an und speichert die Differenz je Satz", async () => {
    const { data, rows } = await oeffnen(antwort({ ...abrechnung, zahlungen: [...abrechnung.zahlungen] }, brutto));
    expect([rows.dirty, rows.gesamt]).toEqual([false, (gesamt / 100).toFixed(2).replace(".", ",")]);
    const pruefen = (positionen: DocumentRows["positionen"]) => {
      const stand = { ...rows, positionen };
      const figures = documentFigures(f, stand, data, false);
      return { rest: documentFieldErrors(f, stand, figures, "2026-12-22").rest, eingabe: documentInput(f, stand, figures) };
    };
    expect(pruefen(rows.positionen).rest).toMatch(/noch nicht verteilt/);
    const minus = position(1900, -2_000, -380);
    const plus = position(700, sieben[0], sieben[1]);
    expect(pruefen([minus]).rest).not.toBeNull();
    expect(pruefen([plus]).rest).not.toBeNull();
    const ganz = pruefen([minus, plus]);
    expect(ganz.rest).toBeNull();
    expect(ganz.eingabe.abrechnung).toBeNull();
    expect(ganz.eingabe.statedGross).toBe(gesamt);
    expect(ganz.eingabe.amounts.map((a) => [a.taxRate, a.net, a.tax])).toEqual([
      [1900, -2_000, -380],
      [700, ...sieben],
    ]);
  });
});
