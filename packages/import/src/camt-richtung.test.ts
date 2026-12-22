import { describe, expect, it } from "vitest";
import { parseCamt053 } from "./camt.ts";
import { StatementParseError } from "./errors.ts";

/*
 * Ob ein Betrag Eingang oder Ausgabe ist, sagt in CAMT nur CdtDbtInd (CRDT oder DBIT): Pflicht bei Saldo und Umsatz,
 * freiwillig am Posten (DFÜ-Abkommen, Anlage 3 V26.11, Kap. 7.1.5 bis 7.1.7). Fehlt es oder steht dort etwas anderes, darf
 * aus einer Ausgabe kein Eingang werden.
 */
const richtung = (wert: string | undefined) => (wert === undefined ? "" : `<CdtDbtInd>${wert}</CdtDbtInd>`);
const umsatz = (wert: string | undefined, { status = "BOOK", posten = "" } = {}) =>
  `<Ntry><Amt Ccy="EUR">49.99</Amt>${richtung(wert)}<Sts><Cd>${status}</Cd></Sts><BookgDt><Dt>2026-10-05</Dt></BookgDt><NtryDtls>${posten}</NtryDtls></Ntry>`;
const saldo = (wert: string | undefined) =>
  `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">49.99</Amt>${richtung(wert)}<Dt><Dt>2026-10-31</Dt></Dt></Bal>`;
const lesen = (inhalt: string) =>
  parseCamt053(
    `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Id>1</Id><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id><Ccy>EUR</Ccy></Acct>${inhalt}</Stmt></BkToCstmrStmt></Document>`,
  );

const UNGUELTIG = [undefined, "", "DEBIT", "dbit"];

describe("Richtung in einer CAMT-Datei (CdtDbtInd)", () => {
  it.each([
    ["CRDT", 4999],
    ["DBIT", -4999],
  ])("liest %s bei Umsatz und Saldo", (wert, betrag) => {
    const auszug = lesen(saldo(wert) + umsatz(wert));
    expect(auszug.closingBalance).toBe(betrag);
    expect(auszug.transactions.map((t) => t.amount)).toEqual([betrag]);
  });

  it.each(UNGUELTIG)("lehnt einen Umsatz mit Richtung %j ab und nennt ihn", (wert) => {
    const datei = () => lesen(umsatz("CRDT") + umsatz(wert));
    expect(datei).toThrow(StatementParseError);
    expect(datei).toThrow(`Ungültige Richtung „${wert ?? ""}“ (Auszug 1, Umsatz 2)`);
  });

  it.each(UNGUELTIG)("lehnt einen Saldo mit Richtung %j ab und nennt ihn", (wert) => {
    expect(() => lesen(saldo(wert))).toThrow(`Ungültige Richtung „${wert ?? ""}“ (Saldo CLBD)`);
  });

  it("lehnt einen negativen Betrag ab, statt aus Minus und DBIT einen Eingang zu machen", () => {
    expect(() => lesen(umsatz("DBIT").replace("49.99", "-49.99"))).toThrow("Negativer Betrag „-49.99“ (Auszug 1, Umsatz 1).");
    expect(() => lesen(saldo("DBIT").replace("49.99", "-49.99"))).toThrow("Negativer Betrag „-49.99“ (Saldo CLBD).");
  });

  it("nimmt für einen Posten ohne eigene Richtung die des Umsatzes und lehnt eine unbekannte ab", () => {
    const posten = (wert: string | undefined, betrag: string) => `<TxDtls><Amt Ccy="EUR">${betrag}</Amt>${richtung(wert)}</TxDtls>`;
    expect(lesen(umsatz("DBIT", { posten: posten(undefined, "59.99") + posten("CRDT", "10.00") })).transactions.map((t) => t.amount)).toEqual([-5999, 1000]);
    expect(() => lesen(umsatz("DBIT", { posten: posten(undefined, "59.99") + posten("CREDIT", "10.00") }))).toThrow("Ungültige Richtung „CREDIT“");
  });

  it("überspringt einen vorgemerkten Umsatz weiter, auch ohne Richtung", () => {
    const auszug = lesen(umsatz("DBIT") + umsatz(undefined, { status: "PDNG" }));
    expect(auszug.transactions).toHaveLength(1);
    expect(auszug.warnings).toEqual(["1 vorgemerkter Umsatz wurde übersprungen."]);
  });
});
