import { describe, expect, it } from "vitest";
import { camtOhneSaldoUndUmsaetze } from "./camt-leer.ts";

/* Aufbau nach ISO 20022 camt.052.001.08: Document/BkToCstmrAcctRpt/Rpt mit Id, Acct, optional Bal (Saldo) und Ntry (Buchung) */
const SALDO = `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">0.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>`;
const BUCHUNG = `<Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-10-05</Dt></BookgDt></Ntry>`;

function bericht(inhalt = "", kopf = '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08">', wurzel = "BkToCstmrAcctRpt"): string {
  return `${kopf}<${wurzel}><GrpHdr><MsgId>M1</MsgId></GrpHdr><Rpt><Id>R1</Id><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>${inhalt}</Rpt></${wurzel}></Document>`;
}

describe("camtOhneSaldoUndUmsaetze", () => {
  it("erkennt einen Bericht ohne Saldo und ohne Buchung als leer", () => {
    expect(camtOhneSaldoUndUmsaetze([bericht()])).toBe(true);
  });

  it("erkennt auch mehrere leere Nachrichten, mit Namensraum-Präfix und XML-Kopf", () => {
    const mitPrafix = `<?xml version="1.0" encoding="UTF-8"?><ns2:Document xmlns:ns2="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><ns2:BkToCstmrAcctRpt><ns2:Rpt><ns2:Id>R1</ns2:Id></ns2:Rpt></ns2:BkToCstmrAcctRpt></ns2:Document>`;
    expect(camtOhneSaldoUndUmsaetze([bericht(), mitPrafix, bericht()])).toBe(true);
  });

  it("ist nicht leer, wenn eine Buchung da ist, auch ohne Saldo", () => {
    expect(camtOhneSaldoUndUmsaetze([bericht(BUCHUNG)])).toBe(false);
  });

  it("ist nicht leer, wenn ein Saldo da ist", () => {
    expect(camtOhneSaldoUndUmsaetze([bericht(SALDO)])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze([bericht(SALDO + BUCHUNG)])).toBe(false);
  });

  it("ist nicht leer, wenn nur eine von zwei Nachrichten leer ist", () => {
    expect(camtOhneSaldoUndUmsaetze([bericht(), bericht(BUCHUNG)])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze([bericht(BUCHUNG), bericht()])).toBe(false);
  });

  it("ist nicht leer, wenn nur einer von mehreren Berichten in einer Nachricht Buchungen hat", () => {
    const zwei = `<Document><BkToCstmrAcctRpt><Rpt><Id>R1</Id></Rpt><Rpt><Id>R2</Id>${BUCHUNG}</Rpt></BkToCstmrAcctRpt></Document>`;
    expect(camtOhneSaldoUndUmsaetze([zwei])).toBe(false);
  });

  it("ist nicht leer bei einem leeren Saldo- oder Buchungsknoten", () => {
    expect(camtOhneSaldoUndUmsaetze([bericht("<Bal/>")])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze([bericht("<Ntry></Ntry>")])).toBe(false);
  });

  it("ist nicht leer bei ungültiger XML", () => {
    expect(camtOhneSaldoUndUmsaetze(["<Document><BkToCstmrAcctRpt><Rpt>"])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze(["kein XML"])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze([bericht(), "<Document><BkToCstmrAcctRpt>"])).toBe(false);
  });

  it("ist nicht leer bei einer leeren Liste", () => {
    expect(camtOhneSaldoUndUmsaetze([])).toBe(false);
  });

  it("ist nicht leer, wenn es kein Kontobericht (camt.052) ist", () => {
    // camt.053 (Tagesauszug) heißt BkToCstmrStmt/Stmt und hat Buchungen unter Stmt/Ntry
    const auszug = `<Document><BkToCstmrStmt><Stmt><Id>S1</Id>${BUCHUNG}</Stmt></BkToCstmrStmt></Document>`;
    expect(camtOhneSaldoUndUmsaetze([auszug])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze(["<Document/>"])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze(["<Document><BkToCstmrAcctRpt/></Document>"])).toBe(false);
  });

  it("wirft nicht, wenn der Parser die XML ablehnt, sondern gilt sie als nicht leer", () => {
    // fast-xml-parser lehnt __proto__ als Elementnamen ab und begrenzt die Tiefe; beides kann eine Bank schicken
    const proto = `<Document><BkToCstmrAcctRpt><Rpt><Id>R1</Id><__proto__>x</__proto__></Rpt></BkToCstmrAcctRpt></Document>`;
    const tief = `<Document><BkToCstmrAcctRpt>${"<a>".repeat(20_000)}${"</a>".repeat(20_000)}</BkToCstmrAcctRpt></Document>`;
    expect(camtOhneSaldoUndUmsaetze([proto])).toBe(false);
    expect(camtOhneSaldoUndUmsaetze([tief])).toBe(false);
  });

  it("löst keine Entities auf: eine Entity, die Buchungen enthielte, zählt nicht als leer, und es braucht keine Erweiterung", () => {
    const dtd = `<?xml version="1.0"?><!DOCTYPE Document [<!ENTITY a "&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY b "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx">]>`;
    const klein = `${dtd}<Document><BkToCstmrAcctRpt><Rpt><Id>&a;</Id></Rpt></BkToCstmrAcctRpt></Document>`;
    expect(camtOhneSaldoUndUmsaetze([klein])).toBe(true);
    // Eine Buchung bleibt eine Buchung, auch wenn eine Entity daneben steht
    expect(camtOhneSaldoUndUmsaetze([klein.replace("<Id>&a;</Id>", `<Id>&a;</Id>${BUCHUNG}`)])).toBe(false);
  });
});
