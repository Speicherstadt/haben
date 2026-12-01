import { describe, expect, it } from "vitest";
import { parseSplitRows, splitRow } from "../../../components/DocumentSplits.tsx";
import { betragszeileGespeichert } from "../../../lib/betragszeile.ts";
import { aufteilungAusDetail, type DocumentFields } from "./-beleg-felder.ts";
import { type DocumentFigures, documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// Ein gesetztes, dann ausgeblendetes Häkchen „Teilleistungen je Monat“ schickt das Formular als „nein“ (sonst lehnt das
// Schema des Servers das Speichern ab)
describe("documentInput: Teilleistungen je Monat (#2182)", () => {
  const felder = (reverseCharge: string | null, serviceFrom: string, serviceTo: string) =>
    ({
      ...{ supplierName: "Beispiel Cloud Ltd.", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", note: "" },
      ...{ documentDate: "2026-04-05", dueDate: "", serviceFrom, serviceTo, category: "software" },
      ...{ ownAccountId: "", payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, reverseCharge, teilleistungen13b: true },
      ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
    }) as unknown as DocumentFields;
  const zahlen = { parsed: [], foreign: false, gross: 30_000, currencyCode: "EUR", privateShareValue: 0, parsedSplits: [] } as unknown as DocumentFigures;

  it("gilt nur, wo das Häkchen zu sehen ist", () => {
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), zahlen, false, []).teilleistungen13b).toBe(true);
    expect(documentInput(felder("drittland", "2026-01-01", "2026-03-31"), zahlen, false, []).teilleistungen13b).toBe(false);
    expect(documentInput(felder("eu", "2026-01-15", "2026-02-10"), zahlen, false, []).teilleistungen13b).toBe(false);
  });

  it("gilt nicht in Fremdwährung und nicht an einer Gutschrift", () => {
    const usd = { ...zahlen, foreign: true, currencyCode: "USD" } as DocumentFigures;
    const gutschrift = { ...zahlen, gross: -30_000 } as DocumentFigures;
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), usd, false, []).teilleistungen13b).toBe(false);
    expect(documentInput(felder("eu", "2026-01-01", "2026-03-31"), gutschrift, false, []).teilleistungen13b).toBe(false);
  });

  it("zeigt am Häkchen, wenn der Zeitraum nicht aus ganzen Monaten besteht", () => {
    expect(documentFieldErrors(felder("eu", "2026-01-15", "2026-04-14"), [], [], zahlen).teilleistungen13b).toBeNull();
    expect(documentFieldErrors(felder("eu", "2026-01-15", "2026-03-31"), [], [], zahlen).teilleistungen13b).toMatch(/am 14\.03\.2026 oder am 14\.04\.2026/);
  });
});

// Eine gespeicherte Entnahme behält beim Speichern ihre Steuer, solange die Steuer des Satzes im Formular dieselbe ist
// (gespeicherteSteuer in DocumentSplits.tsx, #1975): documentFigures muss ihr dazu die Beträge des Formulars geben
describe("documentFigures: Steuer einer gespeicherten Entnahme (#1975)", () => {
  // 25 % von 11,92 €: Telefon 7,52 € mit 1,42 €, Entnahme 2,50 € mit 0,48 €; nach Netto wären es 0,47 €
  const felder = {
    ...{ reverseCharge: null, exchangeRate: "", currency: "EUR", category: "", privateShare: "", vorsteuerAnteil: "", supplierUstId: "" },
  } as unknown as DocumentFields;
  const data = { document: { vorsteuerAbzug: true }, privatanteilJeFuerSich: false, kleinunternehmer: false, ohneVorsteuerabzug: false } as unknown as Detail;
  const zeilen = [splitRow("telefon", 1900, "7,52", "", "", 142, 190), splitRow("privatentnahme", 1900, "2,50", "", "", 48, 190)];
  const betraege = (steuer: string) => [{ ...betragszeileGespeichert(1, 1900, 1_002, 190, false), tax: steuer, vorsteuerAnteil: "" }];

  it("gibt die gespeicherte Steuer mit, solange die Steuer des Satzes bleibt", () => {
    expect(documentFigures(felder, betraege("1,90"), zeilen, data, false).parsedSplits?.map((s) => s.tax)).toEqual([null, 48]);
  });

  it("lässt sie weg, sobald die Steuer laut Rechnung korrigiert ist", () => {
    expect(documentFigures(felder, betraege("2,00"), zeilen, data, false).parsedSplits?.map((s) => s.tax)).toEqual([null, null]);
  });
});

describe("aufteilungAusDetail: gespeicherte Entnahme mit ihrer Steuer (#1975)", () => {
  const splits = [
    { category: "telefon", taxRate: 1900, net: 752, tax: 142, ownAccountId: null, description: "" },
    { category: "privatentnahme", taxRate: 1900, net: 250, tax: 48, ownAccountId: null, description: "" },
  ];
  const detail = (currency: string) => ({ document: { currency }, amounts: [{ taxRate: 1900, net: 1_002, tax: 190 }], splits }) as unknown as Detail;

  it("lädt die Entnahme mit ihrer Steuer und der Steuer des Satzes", () => {
    expect(parseSplitRows(aufteilungAusDetail(detail("EUR")), [{ taxRate: 1900, tax: 190 }])?.map((s) => s.tax)).toEqual([null, 48]);
  });

  it("in Fremdwährung geht keine Steuer mit", () => {
    expect(parseSplitRows(aufteilungAusDetail(detail("USD")), [{ taxRate: 1900, tax: 190 }])?.map((s) => s.tax)).toEqual([null, null]);
  });
});
