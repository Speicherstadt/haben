import { describe, expect, it } from "vitest";
import { suggestMatches, type OpenItem } from "./matching.ts";

/*
 * Verwendungszweck der Rechnung (BT-83, #2554): Ein Fremdsystem nennt auf der Rechnung einen eigenen Verwendungszweck,
 * etwa „Shop-Bestellung 1042-AX“, und der Kunde überweist damit. Er zählt wie eine zweite Rechnungsnummer.
 */

const rechnung = (over: Partial<OpenItem> = {}): OpenItem => ({
  type: "invoice",
  id: "r1",
  number: "SHOP-1042",
  date: "2026-11-30",
  dueDate: "2026-12-14",
  open: 11_900,
  partyName: "Musterkunde GmbH",
  partyIbans: [],
  paymentReference: "Kd 4711 Best 2026-1042-AX",
  ...over,
});

const umsatz = {
  bookingDate: "2026-12-05",
  amount: 11_900,
  counterpartyName: "Erika Beispiel",
  purpose: "KD4711 BEST 20261042AX vielen Dank",
};

describe("Verwendungszweck der Rechnung (BT-83)", () => {
  it("zählt 40 Punkte, unabhängig von Leer- und Trennzeichen", () => {
    const [best] = suggestMatches(umsatz, [rechnung()]);
    expect(best?.item.id).toBe("r1");
    expect(best?.reasons).toEqual(["Betrag stimmt exakt", "Verwendungszweck der Rechnung"]);
    expect(best?.score).toBe(90);
  });

  it("entscheidet bei gleichem Betrag zwischen zwei Rechnungen", () => {
    const [best] = suggestMatches(umsatz, [
      rechnung({ id: "andere", number: "SHOP-1041", date: "2026-11-01", paymentReference: "Kd 4711 Best 2026-1041-BX" }),
      rechnung(),
    ]);
    expect(best?.item.id).toBe("r1");
  });

  it("gilt auch für einen Teilbetrag", () => {
    const [best] = suggestMatches({ ...umsatz, amount: 5_000 }, [rechnung()]);
    expect(best?.reasons).toEqual(["Teilbetrag des offenen Betrags", "Verwendungszweck der Rechnung"]);
    expect(best?.amount).toBe(5_000);
  });

  it("findet ihn auch in der Referenz der Bank, etwa der Transaktions-ID eines Zahlungsdienstleisters", () => {
    const [best] = suggestMatches({ ...umsatz, purpose: "Zahlung", bankReference: "8RX12345AB678901C" }, [rechnung({ paymentReference: "8RX12345AB678901C" })]);
    expect(best?.reasons).toContain("Verwendungszweck der Rechnung");
  });

  it("zählt nicht unter 8 Zeichen nach dem Bereinigen", () => {
    const [best] = suggestMatches({ ...umsatz, purpose: "Shop 1042" }, [rechnung({ paymentReference: "Shop-104" })]);
    expect(best?.reasons).not.toContain("Verwendungszweck der Rechnung");
  });

  it("zählt bei keiner Rechnung, wenn mehrere offene Posten denselben Verwendungszweck haben", () => {
    const allgemein = "Vorkasse Onlineshop";
    const ergebnis = suggestMatches({ ...umsatz, amount: 2_000, purpose: "Vorkasse Onlineshop" }, [
      rechnung({ paymentReference: allgemein }),
      rechnung({ id: "r2", number: "SHOP-1043", paymentReference: "VORKASSE-ONLINESHOP" }),
    ]);
    expect(ergebnis.flatMap((s) => s.reasons)).not.toContain("Verwendungszweck der Rechnung");
  });

  it("zählt nicht, wenn er nur die Rechnungsnummer wiederholt", () => {
    const [best] = suggestMatches({ ...umsatz, amount: 2_000, purpose: "Rechnung SHOP 10420" }, [
      rechnung({ number: "SHOP-10420", paymentReference: "SHOP 10420" }),
    ]);
    expect(best?.reasons ?? []).not.toContain("Verwendungszweck der Rechnung");
  });

  it("zählt nicht zusätzlich zur Rechnungsnummer", () => {
    const [best] = suggestMatches({ ...umsatz, purpose: `SHOP-1042 ${umsatz.purpose}` }, [rechnung()]);
    expect(best?.reasons).toEqual(["Betrag stimmt exakt", "Rechnungsnummer im Verwendungszweck"]);
    expect(best?.score).toBe(90);
  });

  it("ohne Verwendungszweck an der Rechnung bleibt es beim Betrag", () => {
    const [best] = suggestMatches(umsatz, [rechnung({ paymentReference: undefined })]);
    expect(best?.reasons).toEqual(["Betrag stimmt exakt"]);
  });

  it("zählt nicht, wenn er nur der Anfang eines längeren Verwendungszwecks ist (Bestellung 4711 in Bestellung 47110)", () => {
    // Fortlaufende Shop-Bestellungen: Der Kunde der Bestellung 47110 zahlt denselben Preis wie der der Bestellung 4711.
    // Wie bei Rechnungs- und Bestellnummern darf direkt danach keine Ziffer stehen (purposeContainsNumber).
    const [best] = suggestMatches({ ...umsatz, purpose: "Bestellung 47110" }, [rechnung({ paymentReference: "Bestellung 4711" })]);
    expect(best?.reasons ?? []).not.toContain("Verwendungszweck der Rechnung");
  });

  it("zählt nicht, wenn danach ein Buchstabe folgt (Best 1042-A in Best 1042-AX)", () => {
    // Shop-Referenzen enden oft auf Buchstaben; wie bei Bestellnummern gehört ein angrenzender Buchstabe dazu
    const ergebnis = suggestMatches({ ...umsatz, purpose: "Kd 4711 Best 1042-AX" }, [
      rechnung({ id: "alt", number: "SHOP-1", date: "2026-11-01", paymentReference: "Kd 4711 Best 1042-A" }),
      rechnung({ id: "richtig", number: "SHOP-2", date: "2026-11-20", paymentReference: "Kd 4711 Best 1042-AX" }),
    ]);
    expect(ergebnis[0]?.item.id).toBe("richtig");
    expect(ergebnis.find((s) => s.item.id === "alt")?.reasons ?? []).not.toContain("Verwendungszweck der Rechnung");
  });

  it("zählt nicht, wenn er nur die Rechnungsnummer wiederholt, auch wenn sie nur in der Referenz der Bank steht", () => {
    // Die Rechnungsnummer selbst sucht der Abgleich nur im Verwendungszweck; über BT-83 darf sie nicht in die Referenz rutschen
    const [best] = suggestMatches({ ...umsatz, amount: 2_000, purpose: "Zahlung", bankReference: "SHOP10420" }, [
      rechnung({ number: "SHOP-10420", paymentReference: "SHOP 10420" }),
    ]);
    expect(best?.reasons ?? []).not.toContain("Verwendungszweck der Rechnung");
  });
});
