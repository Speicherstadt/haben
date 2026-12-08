import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectStatementFormat, parseStatement } from "./parse.ts";

const lies = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, "..", "test-fixtures", name)));
const text = new TextDecoder().decode(lies("volksbank.csv")).replace(/^﻿/, "");
const [kopf, ...daten] = text.trimEnd().split("\r\n");
const datei = (zeilen: string[]) => new TextEncoder().encode([kopf, ...zeilen].join("\r\n"));
/** Zeile mit geändertem Feld (Spalten wie im Kopf, ab 0 gezählt) */
const mit = (zeile: string, spalte: number, wert: string) =>
  zeile
    .split(";")
    .map((v, i) => (i === spalte ? wert : v))
    .join(";");

describe("Volks- und Raiffeisenbank-CSV (#2496)", () => {
  const auszug = parseStatement(lies("volksbank.csv"), "Umsaetze_DE17123456780004711000_2026.06.30.csv");
  const t = auszug.transactions;

  it("erkennt das Format am Kopf und nimmt IBAN und Bezeichnung des Auftragskontos", () => {
    expect(detectStatementFormat(lies("volksbank.csv"))).toBe("volksbank-csv");
    expect(auszug).toMatchObject({ format: "volksbank-csv", accountIban: "DE17123456780004711000", accountName: "Geschäftskonto", currency: "EUR" });
    expect(auszug.warnings).toEqual([]);
  });

  it("liest Buchungstag, Valutadatum und Beträge mit Vorzeichen und Tausenderpunkt in der Reihenfolge der Datei", () => {
    expect(t.map((x) => x.bookingDate)).toEqual(["2026-06-30", "2026-06-26", "2026-06-15", "2026-06-08", "2026-06-01"]);
    expect(t[2]?.valueDate).toBe("2026-06-16");
    expect(t.map((x) => x.amount)).toEqual([-990, -8400, 119_000, -10_977, -2345]);
    expect(t.map((x) => x.currency)).toEqual(["EUR", "EUR", "EUR", "EUR", "EUR"]);
    expect(auszug.periodFrom).toBe("2026-06-01");
    expect(auszug.periodTo).toBe("2026-06-30");
  });

  it("nimmt Gegenseite, Buchungstext, Verwendungszweck, Gläubiger-ID und Mandatsreferenz", () => {
    expect(t[1]).toMatchObject({
      counterpartyName: "Stadtwerke Musterstadt",
      counterpartyIban: "DE34200505501234567890",
      type: "FOLGELASTSCHRIFT",
      purpose: "Strom Juni 2026 Vertrag 4711",
      creditorId: "DE98ZZZ09999999999",
      mandateReference: "MAND-2026-0815",
    });
    expect(t[0]).toMatchObject({ counterpartyName: "", type: "ABSCHLUSS", purpose: "Abschluss per 30.06.2026" });
    expect(t[0]?.creditorId).toBeUndefined();
    expect(t[0]?.mandateReference).toBeUndefined();
  });

  it("übernimmt nur Gegen-IBANs mit gültiger Prüfziffer, nie die eigene", () => {
    expect(t.map((x) => x.counterpartyIban)).toEqual([undefined, "DE34200505501234567890", "DE26701500009988776655", undefined, undefined]);
    const umbuchung = mit(daten[1]!, 7, "DE17123456780004711000");
    expect(parseStatement(datei([umbuchung])).transactions[0]?.counterpartyIban).toBeUndefined();
  });

  it("lässt Bemerkung und Kennzeichnung aus dem Online-Banking aus dem Umsatz", () => {
    expect(t[2]?.purpose).toBe("RE 2026-0042 Wartung Rauchwarnmelder");
    expect(JSON.stringify(t[2])).not.toContain("Bezahlt");
  });

  it("nimmt die Salden aus „Saldo nach Buchung“, neueste Buchung oben", () => {
    expect(auszug.closingBalance).toBe(234_567);
    expect(auszug.openingBalance).toBe(138_279);
  });

  it("nimmt dieselben Salden, wenn die älteste Buchung oben steht", () => {
    const aufsteigend = parseStatement(datei([...daten].reverse()));
    expect(aufsteigend.closingBalance).toBe(234_567);
    expect(aufsteigend.openingBalance).toBe(138_279);
    expect(aufsteigend.warnings).toEqual([]);
  });

  it("lässt die Salden weg und sagt es, wenn „Saldo nach Buchung“ nicht lückenlos aufgeht", () => {
    // Zwischen der Lastschrift und der Gutschrift fehlt ein Umsatz über 10,00 €
    const luecke = parseStatement(datei([daten[0]!, daten[1]!, mit(daten[2]!, 13, "2.429,57"), daten[3]!, daten[4]!]));
    expect(luecke.openingBalance).toBeUndefined();
    expect(luecke.closingBalance).toBeUndefined();
    expect(luecke.warnings).toEqual(["Die Spalte „Saldo nach Buchung“ geht nicht lückenlos auf; Salden werden nicht übernommen."]);
    expect(luecke.transactions).toHaveLength(5);
  });

  it("lässt die Salden weg und sagt es, wenn eine Zeile keinen Saldo nennt", () => {
    const ohne = parseStatement(datei([daten[0]!, mit(daten[1]!, 13, "")]));
    expect(ohne.closingBalance).toBeUndefined();
    expect(ohne.transactions).toHaveLength(2);
    expect(ohne.warnings).toEqual(["Die Spalte „Saldo nach Buchung“ geht nicht lückenlos auf; Salden werden nicht übernommen."]);
  });

  it("lässt die Salden weg und sagt es, wenn die älteste Zeile keinen Saldo nennt", () => {
    // Älteste Buchung unten ohne Saldo; darüber ein Zahlungseingang über 100,00 € mit Saldo 100,00 €. Ohne die Prüfung
    // auf einen fehlenden Saldo ginge die Kette mit 0 statt des fehlenden Werts auf und erfände einen Anfangssaldo.
    const eingang = mit(mit(mit(daten[2]!, 11, "100,00"), 13, "100,00"), 4, "02.06.2026");
    const ohne = parseStatement(datei([eingang, mit(daten[4]!, 13, "")]));
    expect(ohne.openingBalance).toBeUndefined();
    expect(ohne.closingBalance).toBeUndefined();
    expect(ohne.warnings).toEqual(["Die Spalte „Saldo nach Buchung“ geht nicht lückenlos auf; Salden werden nicht übernommen."]);
  });

  it("liest eine Zeile ohne Valutadatum", () => {
    const ohne = parseStatement(datei([mit(daten[2]!, 5, "")]));
    expect(ohne.transactions[0]?.bookingDate).toBe("2026-06-15");
    expect(ohne.transactions[0]?.valueDate).toBeUndefined();
  });

  it("nimmt Euro bei leerer Währung und lässt einen leeren Buchungstext weg", () => {
    const leer = parseStatement(datei([mit(mit(daten[4]!, 12, ""), 9, "")]));
    expect(leer.transactions[0]?.currency).toBe("EUR");
    expect(leer.transactions[0]?.type).toBeUndefined();
    expect(leer.warnings).toEqual([]);
  });

  it("nimmt die Währung auch in Kleinbuchstaben", () => {
    const klein = parseStatement(datei([mit(daten[4]!, 12, "eur")]));
    expect(klein.transactions[0]?.currency).toBe("EUR");
    expect(klein.warnings).toEqual([]);
  });

  it("zählt übersprungene Leerzeilen in der Zeilennummer eines Fehlers mit", () => {
    expect(() => parseStatement(datei([daten[0]!, ";".repeat(17), mit(daten[1]!, 11, "abc")]))).toThrow("Ungültiger Betrag „abc“ (Zeile 4).");
  });

  it("überspringt Zeilen nur aus Trennzeichen", () => {
    const leerzeile = ";".repeat(17);
    const mitLeerzeile = parseStatement(datei([daten[0]!, leerzeile, daten[1]!, leerzeile]));
    expect(mitLeerzeile.transactions.map((x) => x.amount)).toEqual([-990, -8400]);
    expect(mitLeerzeile.closingBalance).toBe(234_567);
  });

  it("lehnt eine Datei mit Umsätzen mehrerer Konten ab", () => {
    const anderes = mit(daten[1]!, 1, "DE73123456780008150000");
    expect(() => parseStatement(datei([daten[0]!, anderes]))).toThrow("Die CSV-Datei enthält Umsätze mehrerer Konten.");
  });

  it("meldet eine Fremdwährung", () => {
    const usd = parseStatement(datei([mit(daten[4]!, 12, "USD")]));
    expect(usd.transactions[0]?.currency).toBe("USD");
    expect(usd.warnings).toContain("Fremdwährung in der Datei: USD. Haben bucht nur in Euro.");
  });

  it("nennt die Zeile bei ungültigem Betrag oder Datum", () => {
    expect(() => parseStatement(datei([daten[0]!, mit(daten[1]!, 11, "abc")]))).toThrow("Ungültiger Betrag „abc“ (Zeile 3).");
    expect(() => parseStatement(datei([mit(daten[0]!, 4, "")]))).toThrow(/Zeile 2/);
  });

  it("liest einen Export ohne Umsätze ohne Fehler", () => {
    const leer = parseStatement(datei([]));
    expect(leer).toMatchObject({ format: "volksbank-csv", transactions: [], warnings: [] });
    expect(leer.closingBalance).toBeUndefined();
  });
});
