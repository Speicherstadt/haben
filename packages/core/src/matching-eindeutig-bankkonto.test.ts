import { describe, expect, it } from "vitest";
import { eindeutigeRechnungszahlung, type OpenItem, suggestMatches } from "./matching.ts";

/*
 * Wann eine Rechnungsnummer im Verwendungszweck am Bankkonto ohne Klick zählt: `AN-`, `AB-` und `LS-` sind die
 * Standardkürzel von Haben für Angebote, Auftragsbestätigungen und Lieferscheine, 2026-001 ist die Standardnummer einer
 * Rechnung (number-format.ts). AN-2026-001 ist also eine andere Nummer als 2026-001.
 */

const rechnung = (number: string, paymentReference?: string): OpenItem => ({
  type: "invoice",
  id: "r1",
  number,
  date: "2026-09-25",
  dueDate: "2026-10-09",
  open: 59_500,
  partyName: "Nordwerk Software GmbH",
  partyIbans: [],
  paymentReference,
});

const vorschlaege = (purpose: string, item: OpenItem, weitere: OpenItem[] = []) =>
  suggestMatches({ bookingDate: "2026-10-06", amount: 59_500, counterpartyName: "Nordwerk Software GmbH", purpose }, [item, ...weitere]);

const bucht = (purpose: string, item = rechnung("2026-001"), optionen?: { bestellnummerReicht: boolean }) =>
  eindeutigeRechnungszahlung({ amount: 59_500, purpose, currency: "EUR" }, vorschlaege(purpose, item), optionen) !== null;

describe("Rechnungsnummer am Bankkonto ohne Klick", () => {
  it.each([
    "Angebot AN-2026-001",
    "AN-2026-001",
    "an-2026001",
    "AN_2026-001",
    "AN–2026-001",
    "AN 2026-001",
    "AN - 2026-001",
    "Anzahlung AB-2026-001",
    "Lieferschein LS-2026-001",
    "WC-2026-001",
    "Shop-2026-001",
    "KD-2026-001",
    "Café-2026-001",
    "Cafe\u0301-2026-001",
    "WC\u20112026-001",
    "WC\u22122026-001",
    "Webserver-2026-001",
    "Jörg-2026-001",
    "Do\u0308r-2026-001",
    "WC_2026-001",
    "WC–2026-001",
    "Rechnung zu AN-2026-001",
    "Angebot AN-10023-2026-001",
    "Angebot AN-K-0023-2026-001",
  ])("„%s“ trägt das Kürzel einer anderen Nummer: nur ein Vorschlag", (purpose) => {
    expect(bucht(purpose)).toBe(false);
    expect(vorschlaege(purpose, rechnung("2026-001"))[0]?.item.id).toBe("r1");
  });

  it.each([
    "Angebot 2026-001",
    "Angebot Nr. 2026-001",
    "Angebotsnummer: 2026-001",
    "Ang.-Nr. 2026-001",
    "Kostenvoranschlag 2026-001",
    "KVA 2026-001",
    "Auftrag 2026-001",
    "Auftrags-Nr. 2026-001",
    "Auftr.-Nr. 2026-001",
    "Auftragsbestätigung 2026-001",
    "Auftragsbestaetigung 2026-001",
    "Auftragsbest. 2026-001",
    "AB 2026-001",
    "Rahmenauftrag 2026-001",
    "Bestellung #2026-001",
    "Onlinebestellung 2026-001",
    "Bestell-Nr.: 2026-001",
    "Bestell-Nr.:  2026-001",
    "Best.-Nr. 2026-001",
    "Quote 2026-001",
    "Quotation No. 2026-001",
    "Offer 2026-001",
    "Order No. 2026-001",
    "Order confirmation 2026-001",
    "Delivery note number 2026-001",
    "PO 2026-001",
    "Lieferschein 2026-001",
    "LS 2026-001",
    "Vertragsnummer 2026-001",
    "Contract No. 2026-001",
    "Webprojekt 2026-001",
    "Project No. 2026-001",
    "Kunde 2026-001",
    "Kundennummer 2026-001",
    "Kunden-Nr. 2026-001",
    "Kd.-Nr. 2026-001",
    "KdNr 2026-001",
    "Customer 2026-001",
    "Rechnung zum Angebot 2026-001",
  ])("„%s“ nennt ausdrücklich etwas anderes als eine Rechnung: nur ein Vorschlag", (purpose) => {
    expect(bucht(purpose)).toBe(false);
    expect(vorschlaege(purpose, rechnung("2026-001"))[0]?.item.id).toBe("r1");
  });

  it.each([
    "RE-2026-001",
    "RE 2026-001",
    "RG 2026-001",
    "Rg.-Nr. 2026-001",
    "ReNr-2026-001",
    "Rech-2026-001",
    "RechNr-2026-001",
    "R-2026-001",
    "Faktura-2026-001",
    "Rechn.-Nr. 2026-001",
    "Rechnung 2026-001",
    "Rechnung-2026-001",
    "Rechnungsnummer: 2026-001",
    "Schlussrechnung-2026-001",
    "Invoice 2026-001",
    "INV-2026-001",
    "Nr-2026-001",
    "RE-10023-2026-001",
  ])("„%s“ meint eine Rechnung: bucht", (purpose) => {
    expect(bucht(purpose)).toBe(true);
  });

  it.each([
    "2026-001",
    "2026-001 Webdesign",
    "Zahlung 2026-001",
    "Webdesign Oktober 2026-001",
    "Webdesign - 2026-001",
    "Nordwerk Software GmbH/2026-001",
    "SVWZ+2026-001",
    "Mahnung 2026-001",
    "Dauerauftrag 2026-001",
    "Zahlungsauftrag 2026-001",
    "Überweisungsauftrag 2026-001",
    "Lageplan 2026-001",
    "Reparatur Recorder 2026-001",
    "Sanierung WC 2026-001",
    "Kd.-Nr. 10023, 2026-001",
    "Kundennummer 10023 / 2026-001",
  ])("„%s“ nennt nichts anderes: bucht", (purpose) => {
    expect(bucht(purpose)).toBe(true);
  });

  it.each(["Rechnung 2026-001 zu Angebot AN-2026-001", "Angebot AN-2026-001, Rechnung 2026-001", "Angebot 2026-001 Rechnung 2026-001"])(
    "„%s“ nennt beide: Eine Stelle, die zur Rechnung passt, reicht",
    (purpose) => {
      expect(bucht(purpose)).toBe(true);
    },
  );

  it.each<[string, string, boolean]>([
    ["1001", "Zahlung 1001", true],
    ["1001", "WC-1001", false],
    ["1001", "Kundennummer 1001", false],
    // Fortlaufend ohne Jahr: Die Nummer des Angebots endet genauso
    ["1001", "Angebot AN-2026-1001", false],
    ["1001", "Angebot 2026-1001", false],
    ["001", "AN-2026-001", false],
    // Mit eigenem Kürzel ist sie als Rechnungsnummer zu erkennen, gleich wie der Zahler die Zahlung nennt
    ["RE-1001", "Auftrag RE-1001", true],
    ["RE-1001", "Rechnung-RE-1001", true],
    ["RE-1001", "Nordwerk Software GmbH/RE-1001", true],
    // Format {KUNDENNR}-{NNN}: Das Angebot trägt dieselbe Kundennummer
    ["K-0001-001", "Rechnung K-0001-001", true],
    ["K-0001-001", "Angebot AN-K-0001-001", false],
  ])("Rechnung %s, „%s“: %s", (number, purpose, erwartet) => {
    expect(bucht(purpose, rechnung(number))).toBe(erwartet);
  });

  // Eine Rechnung aus einem Fremdsystem gibt ihren Verwendungszweck selbst vor (BT-83); mit ihm ist sie gemeint
  it.each<[string, string, string, boolean]>([
    ["2026-001", "WC-2026-001", "WC-2026-001", true],
    ["2026-001", "Auftrag 2026-001", "Zahlung Auftrag 2026-001", true],
    ["2026-001", "WC-2026-001", "WC-2026-001A", false],
    ["2026-001", "WC-2026-001", "AN-WC-2026-001", false],
    ["2026-001", "Auftrag 2026-001", "Angebot AN-2026-001", false],
    ["2026-001", "2026-001", "Angebot AN-2026-001", false],
    // Er nennt die Rechnung auch neben der Nummer eines Angebots, wie allein
    ["2026-001", "Vorkasse Onlineshop", "Vorkasse Onlineshop AN-2026-001", true],
    ["2026-001", "Vorkasse Onlineshop", "Onlineshop AN-2026-001", false],
    // Beginnt er mit der Rechnungsnummer, steht das fremde Kürzel oder Wort nicht in ihm
    ["2026-001", "2026-001 Webdesign", "Angebot AN-2026-001 Webdesign", false],
    ["2026-001", "2026-001 Webdesign", "Angebot 2026-001 Webdesign", false],
    ["2026-001", "2026-001 Webdesign", "2026-001 Webdesign", true],
    // Die Rechnungsnummer selbst muss auch hier für sich stehen, und er zählt erst ab acht Zeichen
    ["2026-001", "WC2026-001", "WC2026-001", false],
    ["1001", "WC1001", "WC1001", false],
    ["RE-1001", "WCRE-1001", "WCRE-1001", false],
  ])("Rechnung %s mit dem Verwendungszweck „%s“, „%s“: %s", (number, paymentReference, purpose, erwartet) => {
    expect(bucht(purpose, rechnung(number, paymentReference))).toBe(erwartet);
  });

  it("ein Verwendungszweck, den zwei offene Rechnungen tragen, nennt keine von beiden", () => {
    const projekt = "Projekt 2026-001";
    const zweite: OpenItem = { ...rechnung("2026-014", projekt), id: "r2", open: 120_000 };
    const alle = vorschlaege(projekt, rechnung("2026-001", projekt), [zweite]);
    expect(alle.map((v) => v.item.id)).toEqual(["r1"]);
    expect(eindeutigeRechnungszahlung({ amount: 59_500, purpose: projekt, currency: "EUR" }, alle)).toBeNull();
  });

  it("ein angehängtes Kürzel zählt auch beim Zahlungsdienstleister zur Nummer, wenn die Rechnungsnummer Buchstaben hat", () => {
    const beimDienstleister = { bestellnummerReicht: true };
    expect(bucht("Zahlung · Angebot AN-K-0001-001", rechnung("K-0001-001"), beimDienstleister)).toBe(false);
    expect(bucht("Zahlung · K-0001-001", rechnung("K-0001-001"), beimDienstleister)).toBe(true);
  });

  it.each([
    ["2026-001", "WC-Nr-2026-001", false],
    ["2026-001", "Shop-Nr-2026-001", false],
    ["2026-001", "Beleg-Nr-2026-001", false],
    ["2026-001", "AN-R-2026-001", false],
    ["K-0001-001", "Angebots-Nr-K-0001-001", false],
    ["K-0001-001", "Bestell-Nr-K-0001-001", false],
    ["K-0001-001", "Auftrags-Nr-K-0001-001", false],
    ["2026-001", "Nr-2026-001", true],
    ["2026-001", "Rg.-Nr-2026-001", true],
    ["2026-001", "Rechnungs-Nr-2026-001", true],
  ])("fremdes Kürzel vor „-Nr-“/„-R-“ bleibt Vorschlag (%s, „%s“ -> %s)", (number, purpose, erwartet) => {
    expect(bucht(purpose, rechnung(number))).toBe(erwartet);
  });

  // Der Text kommt vom Zahler
  it.each([
    ["Kürzel", "an-1111-111 ".repeat(16_000)],
    ["Wörter", "angebots nr. ".repeat(16_000)],
    ["Ziffern mit Trennzeichen", "1-".repeat(100_000)],
    ["Leerzeichen", `an${" ".repeat(200_000)}`],
  ])("ein langer Text bleibt schnell: %s", (_fall, text) => {
    const start = performance.now();
    bucht(`${text}an-1111-111`, rechnung("1111-111"));
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
