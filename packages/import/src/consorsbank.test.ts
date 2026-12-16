import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBalanceContinuity, detectStatementFormat, parseStatement } from "./index.ts";

const datei = readFileSync(join(import.meta.dirname, "..", "test-fixtures", "consorsbank.csv"));
const text = new TextDecoder().decode(datei).replace(/^\uFEFF/, "");
const ersetzt = (von: string, nach: string) => new TextEncoder().encode(text.replace(von, nach));

describe("Consorsbank-CSV (12 Spalten)", () => {
  const auszug = parseStatement(new Uint8Array(datei), "Umsatzuebersicht_123456789.csv");
  const t = auszug.transactions;

  it("erkennt das Format ohne eigene IBAN und übernimmt den Saldo aus dem Kopfblock", () => {
    expect(detectStatementFormat(new Uint8Array(datei))).toBe("consorsbank-csv");
    expect(auszug.format).toBe("consorsbank-csv");
    expect(auszug.accountIban).toBeUndefined();
    expect(auszug.accountName).toBeUndefined();
    expect(auszug.currency).toBe("EUR");
    expect(auszug.periodFrom).toBe("2026-09-15");
    expect(auszug.periodTo).toBe("2026-10-01");
    expect(auszug.closingBalance).toBe(342_860);
    expect(auszug.openingBalance).toBe(150_100);
    expect(auszug.statedBalance).toEqual({ date: "2026-10-01", amount: 342_860 });
  });

  it("überspringt vorgemerkte Umsätze und meldet sie als Hinweis", () => {
    expect(t).toHaveLength(6);
    expect(auszug.warnings).toEqual(["1 vorgemerkter Umsatz wurde übersprungen."]);
  });

  it("überspringt auch „vorgemerkt“ in der Buchungsspalte und zählt mehrere im Plural", () => {
    const mitZweitem = ersetzt("01.10.2026;01.10.2026;Nordwerk Software GmbH", "vorgemerkt;01.10.2026;Nordwerk Software GmbH");
    const s = parseStatement(mitZweitem);
    expect(s.transactions).toHaveLength(5);
    expect(s.warnings).toEqual(["2 vorgemerkte Umsätze wurden übersprungen."]);
  });

  it("liest Betrag, Buchungs- und Wertstellung, Name, Zweck und Buchungstext", () => {
    expect(t.map((x) => x.amount)).toEqual([238_000, -85_000, -2_380, -4_210, -1_250, 47_600]);
    expect(t.map((x) => x.bookingDate)).toEqual(["2026-10-01", "2026-09-29", "2026-09-25", "2026-09-22", "2026-09-18", "2026-09-15"]);
    expect(t.map((x) => x.valueDate)).toEqual(["2026-10-01", "2026-09-30", "2026-09-25", "2026-09-22", "2026-09-18", "2026-09-15"]);
    expect(t.map((x) => x.counterpartyName)).toEqual([
      "Nordwerk Software GmbH",
      "Bürohaus Nord GmbH",
      "Wolkenwerk Cloud",
      "Musterhandel GmbH",
      "Fehlerhafte Bank AG",
      "Alpenblick Media AG",
    ]);
    expect(t.map((x) => x.purpose)).toEqual([
      "RE 2026-031 Leistungen September",
      "Miete Büro Oktober 2026",
      "VISA 12345678 WOLKENWERK 24.09",
      "Einkauf Filiale 07",
      "Test ungültige Prüfziffer",
      "Pauschale Wartung 09/2026",
    ]);
    expect(t.map((x) => x.type)).toEqual([
      "EURO-Überweisung",
      "Dauerauftrag",
      "VISA Kartenzahlung",
      "Lastschrift (Einzugsermächtigung)",
      "EURO-Überweisung",
      "Dauerauftragsgutschrift",
    ]);
  });

  it("nimmt die Gegen-IBAN nur mit gültigem Aufbau und gültiger Prüfziffer", () => {
    expect(t.map((x) => x.counterpartyIban)).toEqual([
      "DE89370400440532013000",
      "DE02120300000000202051",
      // n/a
      undefined,
      // 9-stellige Händlernummer / Kontonummer
      undefined,
      // Falsche Prüfziffer
      undefined,
      "IE29AIBK93115212345678",
    ]);
  });

  it("lässt die Salden weg und gibt einen Hinweis, wenn das Saldo-Datum vor der letzten Buchung liegt", () => {
    const s = parseStatement(ersetzt("3.428,60;EUR;01.10.2026;", "3.428,60;EUR;28.09.2026;"));
    expect(s.openingBalance).toBeUndefined();
    expect(s.closingBalance).toBeUndefined();
    expect(s.statedBalance).toEqual({ date: "2026-09-28", amount: 342_860 });
    expect(s.periodFrom).toBe("2026-09-15");
    expect(s.periodTo).toBe("2026-10-01");
    expect(s.warnings).toEqual([
      "1 vorgemerkter Umsatz wurde übersprungen.",
      "Der Kontostand vom 2026-09-28 passt nicht zum Zeitraum der Umsätze; Salden werden nicht übernommen.",
    ]);
  });

  it("ordnet den Endsaldo einem späteren Stichtag zu, wie bei DKB", () => {
    const s = parseStatement(ersetzt("3.428,60;EUR;01.10.2026;", "3.428,60;EUR;08.10.2026;"));
    expect(s).toMatchObject({ periodFrom: "2026-09-15", periodTo: "2026-10-08", closingBalance: 342_860, openingBalance: 150_100 });
    expect(checkBalanceContinuity(s, { openingBalance: 340_000, periodFrom: "2026-10-02" })).toMatchObject({ ok: true });
  });

  it("liest Kopfblock und Tabelle über die Spaltennamen, auch bei anderer Reihenfolge", () => {
    const csv = [
      "Datum;Währung für Saldo;Saldo",
      "15.10.2026;EUR;500,00",
      "Währung;Betrag;Sender/Empfänger;Verwendungszweck;Valuta;Buchung;IBAN;Buchungstext",
      "EUR;-25,50;Musterladen;Einkauf;15.10.2026;14.10.2026;n/a;VISA Kartenzahlung",
    ].join("\n");
    const s = parseStatement(new TextEncoder().encode(csv));
    expect(s).toMatchObject({
      format: "consorsbank-csv",
      openingBalance: 52_550,
      closingBalance: 50_000,
      periodFrom: "2026-10-14",
      periodTo: "2026-10-15",
      warnings: [],
    });
    expect(s.transactions).toEqual([
      {
        index: 0,
        bookingDate: "2026-10-14",
        valueDate: "2026-10-15",
        amount: -2_550,
        currency: "EUR",
        counterpartyName: "Musterladen",
        counterpartyIban: undefined,
        purpose: "Einkauf",
        type: "VISA Kartenzahlung",
      },
    ]);
  });

  it("nimmt einen Export ohne gebuchte Umsätze an", () => {
    const kopf = text.split("\n").slice(0, 10).join("\n");
    const s = parseStatement(new TextEncoder().encode(kopf));
    expect(s.format).toBe("consorsbank-csv");
    expect(s.transactions).toEqual([]);
    expect(s.openingBalance).toBe(342_860);
    expect(s.closingBalance).toBe(342_860);
    expect(s.warnings).toEqual(["1 vorgemerkter Umsatz wurde übersprungen."]);
  });

  it("warnt bei Fremdwährung in Umsatz oder Kopfblock", () => {
    const sZeile = parseStatement(ersetzt("-23,80;EUR", "-23,80;USD"));
    expect(sZeile.warnings.join()).toMatch(/Fremdwährung.*USD/);
    const sKopf = parseStatement(ersetzt("3.428,60;EUR;01.10.2026;", "3.428,60;CHF;01.10.2026;"));
    expect(sKopf.warnings.join()).toMatch(/Fremdwährung.*CHF/);
  });

  it("meldet ungültige Beträge und Daten mit Zeilennummer", () => {
    expect(() => parseStatement(ersetzt("-23,80;EUR", "abc;EUR"))).toThrow(/Ungültiger Betrag „abc“ \(Zeile 13\)/);
    expect(() => parseStatement(ersetzt("25.09.2026;25.09.2026;Wolkenwerk", "kein-datum;25.09.2026;Wolkenwerk"))).toThrow(
      /Ungültiges Datum „kein-datum“ \(Zeile 13\)/,
    );
  });
});

describe("Consorsbank-CSV (9 Spalten ohne Abschnittszeilen)", () => {
  const neun = readFileSync(join(import.meta.dirname, "..", "test-fixtures", "consorsbank-9spalten.csv"));
  const auszug = parseStatement(new Uint8Array(neun), "Umsatzuebersicht_987654321.csv");

  it("erkennt das 9-Spalten-Format, übernimmt Salden und alle Umsätze", () => {
    expect(detectStatementFormat(new Uint8Array(neun))).toBe("consorsbank-csv");
    expect(auszug.accountIban).toBeUndefined();
    expect(auszug.accountName).toBeUndefined();
    expect(auszug).toMatchObject({
      format: "consorsbank-csv",
      currency: "EUR",
      periodFrom: "2026-01-28",
      periodTo: "2026-01-31",
      openingBalance: 150_290,
      closingBalance: 215_000,
      statedBalance: { date: "2026-01-31", amount: 215_000 },
      warnings: [],
    });
    expect(auszug.transactions).toEqual([
      {
        index: 0,
        bookingDate: "2026-01-31",
        valueDate: "2026-01-31",
        amount: -4_900,
        currency: "EUR",
        counterpartyName: "Musterfirma GmbH",
        counterpartyIban: "DE89370400440532013000",
        purpose: "Beitrag 01/2026",
        type: "Lastschrift (Einzugsermächtigung)",
      },
      {
        index: 1,
        bookingDate: "2026-01-31",
        valueDate: "2026-02-02",
        amount: -80_000,
        currency: "EUR",
        counterpartyName: "Vermieter Beispiel",
        counterpartyIban: "DE02120300000000202051",
        purpose: "Miete 01/2026",
        type: "Dauerauftrag",
      },
      {
        index: 2,
        bookingDate: "2026-01-30",
        valueDate: "2026-01-30",
        amount: -390,
        currency: "EUR",
        counterpartyName: "",
        counterpartyIban: undefined,
        purpose: "Kontoführungsentgelt",
        type: "Gebühren",
      },
      {
        index: 3,
        bookingDate: "2026-01-28",
        valueDate: "2026-01-28",
        amount: 150_000,
        currency: "EUR",
        counterpartyName: "Kunde Nord AG",
        counterpartyIban: "DE02500105170137075030",
        purpose: "Rechnung 2026-001",
        type: "EURO-Überweisung",
      },
    ]);
  });
});
