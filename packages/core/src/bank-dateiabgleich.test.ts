import { describe, expect, it } from "vitest";
import { mitDateienPaaren } from "./bank-dateiabgleich.ts";

const zeile = (counterpartyName: string, purpose = "", counterpartyIban?: string) => ({
  counterpartyName,
  purpose,
  counterpartyIban,
  amount: -1000,
  bookingDate: "2026-10-05",
});
const datei = { ...zeile("Stromwerk Nord GmbH", "Oktober"), id: "Strom" };

describe("Umsätze aus Abruf und Datei verbinden", () => {
  it("lässt eine Zeile ohne Angaben die passende Zahlung nicht vorwegnehmen", () => {
    const strom = zeile("STROMWERK NORD", "Abschlag");
    expect([...mitDateienPaaren([zeile(""), strom], [datei])]).toEqual([[strom, "Strom"]]);
  });

  it("erkennt den Namen auch im Verwendungszweck und verbraucht eine Datei nur einmal", () => {
    const strom = zeile("Kartenzahlung", "Einkauf bei Stromwerk Nord");
    expect([...mitDateienPaaren([strom, zeile("Kartenzahlung", "Einkauf bei Stromwerk")], [datei])]).toEqual([[strom, "Strom"]]);
  });

  it("verbindet nicht allein an der Rechtsform, einer Zahl oder dem Buchungstext", () => {
    const baecker = zeile("Bäcker GmbH 123", "Kartenzahlung");
    expect(mitDateienPaaren([baecker], [{ ...datei, purpose: "Kartenzahlung 123" }]).size).toBe(0);
  });

  it("gibt bei gleicher Gegen-IBAN der passenden Rechnung Vorrang und übergeht keine andere IBAN", () => {
    const erste = zeile("Stromwerk", "Rechnung 1", "DE89 3704 0044 0532 0130 00");
    const zweite = zeile("Stromwerk", "Rechnung 2", "DE89370400440532013000");
    const dritte = zeile("Stromwerk", "Rechnung 2", "DE12500105170648489890");
    const auszug = { ...zweite, purpose: "RECHNUNG  2", id: "R2" };
    expect([...mitDateienPaaren([dritte, erste, zweite], [auszug])]).toEqual([[zweite, "R2"]]);
  });

  it("bevorzugt bei fehlendem Namen in der Datei die passende Rechnung", () => {
    const erste = zeile("Stromwerk", "Rechnung 1");
    const zweite = zeile("Stromwerk", "Rechnung 2");
    const auszug = { ...zeile("", "RECHNUNG 2"), id: "R2" };
    expect([...mitDateienPaaren([erste, zweite], [auszug])]).toEqual([[zweite, "R2"]]);
  });

  it("beachtet Buchungstag, Betrag und Vorzeichen", () => {
    const andere = [
      { ...datei, amount: 1000 },
      { ...datei, amount: -1001 },
      { ...datei, bookingDate: "2026-10-06" },
    ];
    expect(mitDateienPaaren(andere, [datei]).size).toBe(0);
  });
});
