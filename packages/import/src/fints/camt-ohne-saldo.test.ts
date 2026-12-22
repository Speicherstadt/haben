import type { Transaction } from "lib-fints";
import { describe, expect, it } from "vitest";
import { type Auszug, camtBerichte, camtMangel, camtMitPlatzhalter, camtOhnePlatzhalter } from "./camt-ohne-saldo.ts";

/* Aufbau nach ISO 20022 camt.052.001.08: Document/BkToCstmrAcctRpt/Rpt mit Id, Acct, optional Bal (Saldo) und Ntry (Buchung) */
const SALDO = `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">0.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>`;
const BUCHUNG = `<Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-10-05</Dt></BookgDt></Ntry>`;
const PLATZHALTER = '<Bal><Amt Ccy="XXX">0</Amt></Bal>';

function nachricht(...berichte: string[]): string {
  return `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><GrpHdr><MsgId>M1</MsgId></GrpHdr>${berichte.join("")}</BkToCstmrAcctRpt></Document>`;
}

const bericht = (inhalt = "") => `<Rpt><Id>R1</Id><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>${inhalt}</Rpt>`;

const status = (sts: string) => BUCHUNG.replace("<Sts><Cd>BOOK</Cd></Sts>", sts);
const mangel = (buchung: string) => camtMangel(camtBerichte([nachricht(bericht(buchung))]) ?? []);

describe("camtBerichte", () => {
  it("nennt je Bericht, ob ein Saldo da ist, und ohne Saldo jeden Umsatz", () => {
    expect(camtBerichte([nachricht(bericht(SALDO + BUCHUNG), bericht(BUCHUNG + BUCHUNG)), nachricht(bericht())])).toEqual([
      { saldo: true, umsaetze: [] },
      { saldo: false, umsaetze: [{ gebucht: true }, { gebucht: true }] },
      { saldo: false, umsaetze: [] },
    ]);
  });

  it("liest auch mit Namensraum-Präfix und XML-Kopf", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><n:Document xmlns:n="urn:x"><n:BkToCstmrAcctRpt><n:Rpt><n:Id>R1</n:Id></n:Rpt></n:BkToCstmrAcctRpt></n:Document>`;
    expect(camtBerichte([xml])).toEqual([{ saldo: false, umsaetze: [] }]);
  });

  it.each([
    ["ungültiges XML", "<Document><BkToCstmrAcctRpt><Rpt>"],
    ["kein XML", "kein XML"],
    // camt.053 (Tagesauszug) heißt BkToCstmrStmt/Stmt
    ["ein camt.053", `<Document><BkToCstmrStmt><Stmt><Id>S1</Id>${BUCHUNG}</Stmt></BkToCstmrStmt></Document>`],
    ["ein leeres Dokument", "<Document/>"],
    ["ein Dokument ohne Inhalt", "<Document><BkToCstmrAcctRpt/></Document>"],
    ["einen Bericht ohne Inhalt", nachricht("<Rpt/>")],
    // fast-xml-parser lehnt __proto__ als Elementnamen ab und begrenzt die Tiefe
    ["__proto__ als Elementname", nachricht(bericht("<__proto__>x</__proto__>"))],
    ["zu tiefe Verschachtelung", nachricht(bericht(`${"<a>".repeat(20_000)}${"</a>".repeat(20_000)}`))],
  ])("liest die Antwort nicht, wenn eine Nachricht %s ist", (_, xml) => {
    expect(camtBerichte([xml])).toBeUndefined();
    expect(camtBerichte([nachricht(bericht(BUCHUNG)), xml])).toBeUndefined();
  });

  it("löst keine Entities auf und findet den Umsatz daneben", () => {
    const dtd = `<!DOCTYPE Document [<!ENTITY a "&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY b "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx">]>`;
    const mitEntity = (inhalt: string) => dtd + nachricht(bericht(inhalt).replace("<Id>R1</Id>", "<Id>&a;</Id>"));
    expect(camtBerichte([mitEntity("")])).toEqual([{ saldo: false, umsaetze: [] }]);
    expect(camtBerichte([mitEntity(BUCHUNG)])).toEqual([{ saldo: false, umsaetze: [{ gebucht: true }] }]);
    const betrag = mitEntity(BUCHUNG.replace("10.00", "&zehn;")).replace("<!ENTITY a", '<!ENTITY zehn "10.00"><!ENTITY a');
    expect(camtBerichte([betrag])).toEqual([{ saldo: false, umsaetze: [{ gebucht: true, mangel: "Amt" }] }]);
  });

  it("prüft bei UTF-8 im XML-Kopf denselben Text, den lib-fints liest", () => {
    // Die Bytes kommen als Latin-1 an; A0 wäre dort ein Leerzeichen hinter DBIT, in UTF-8 ist es ungültig
    const xml = nachricht(bericht(BUCHUNG.replace("CRDT", "DBIT\u00A0")));
    const kopf = (zeichensatz: string) => `<?xml version="1.0" encoding="${zeichensatz}"?>${xml}`;
    expect(camtBerichte([kopf("ISO-8859-1")])).toEqual([{ saldo: false, umsaetze: [{ gebucht: true }] }]);
    expect(camtBerichte([kopf("UTF-8")])).toEqual([{ saldo: false, umsaetze: [{ gebucht: true, mangel: "CdtDbtInd" }] }]);
  });

  it("hält PDNG und INFO für nicht gebucht, BOOK und keinen Status für gebucht", () => {
    const gebucht = (sts: string) => camtBerichte([nachricht(bericht(status(sts)))])?.[0]?.umsaetze;
    expect(["<Sts><Cd>BOOK</Cd></Sts>", "<Sts>BOOK</Sts>", ""].map(gebucht)).toEqual([[{ gebucht: true }], [{ gebucht: true }], [{ gebucht: true }]]);
    expect(["<Sts><Cd>PDNG</Cd></Sts>", "<Sts>PDNG</Sts>", "<Sts><Cd>INFO</Cd></Sts>"].map(gebucht)).toEqual([
      [{ gebucht: false }],
      [{ gebucht: false }],
      [{ gebucht: false }],
    ]);
  });
});

describe("camtMangel", () => {
  it("nennt Bericht, Umsatz und Feld", () => {
    const berichte = camtBerichte([nachricht(bericht(BUCHUNG)), nachricht(bericht(BUCHUNG + BUCHUNG.replace("CRDT", "")))]);
    expect(camtMangel(berichte ?? [])).toBe("CAMT ohne Saldo, Umsatz 2 in Bericht 2: CdtDbtInd fehlt oder ist nicht lesbar");
  });

  it.each([
    ["Ntry", "<Ntry></Ntry>"],
    ["Sts", status("<Sts><Cd>FUTR</Cd></Sts>")],
    ["Sts", status("<Sts/>")],
    ["Amt", BUCHUNG.replace("10.00", "")],
    ["Amt", BUCHUNG.replace("10.00", "10,00")],
    ["Amt", BUCHUNG.replace("10.00", "-10.00")],
    ["Amt", BUCHUNG.replace("10.00", "10.005")],
    ["Amt", BUCHUNG.replace("10.00", "&zehn;")],
    ["CdtDbtInd", BUCHUNG.replace("CRDT", "HABEN")],
    ["BookgDt", BUCHUNG.replace("2026-10-05", "2026-02-30")],
    ["BookgDt", BUCHUNG.replace("2026-10-05", "05.10.2026")],
    ["BookgDt", BUCHUNG.replace("<Dt>2026-10-05</Dt>", "")],
  ])("beanstandet %s in %s", (feld, buchung) => {
    expect(mangel(buchung)).toBe(`CAMT ohne Saldo, Umsatz 1 in Bericht 1: ${feld} fehlt oder ist nicht lesbar`);
  });

  it("beanstandet weder vollständige noch nicht gebuchte Umsätze noch Berichte mit Saldo", () => {
    expect(mangel(BUCHUNG)).toBeUndefined();
    expect(mangel(BUCHUNG.replace("10.00", "10.00000"))).toBeUndefined();
    expect(mangel(status("<Sts><Cd>PDNG</Cd></Sts>").replace(/<BookgDt>.*<\/BookgDt>/, ""))).toBeUndefined();
    expect(mangel(`${SALDO}<Ntry></Ntry>`)).toBeUndefined();
    // Ein leerer Saldo ist kein fehlender: lib-fints lehnt den Bericht ab
    expect(mangel("<Bal/><Ntry></Ntry>")).toBeUndefined();
  });
});

describe("camtMitPlatzhalter", () => {
  it("ergänzt nur Berichte ohne Saldo", () => {
    expect(camtMitPlatzhalter(nachricht(bericht(BUCHUNG), bericht(SALDO), bericht()))).toBe(
      nachricht(bericht(BUCHUNG + PLATZHALTER), bericht(SALDO), bericht(PLATZHALTER)),
    );
  });

  it("findet das Ende mit Namensraum-Präfix", () => {
    const xml = "<n:Document><n:BkToCstmrAcctRpt><n:Rpt><n:Id>R1</n:Id></n:Rpt ></n:BkToCstmrAcctRpt></n:Document>";
    expect(camtMitPlatzhalter(xml)).toBe(xml.replace("</n:Rpt >", `${PLATZHALTER}</n:Rpt >`));
  });

  it("lässt eine Nachricht unverändert, in der </Rpt> auch woanders steht", () => {
    const xml = nachricht(bericht(`<!-- </Rpt> -->${BUCHUNG}`));
    expect(camtMitPlatzhalter(xml)).toBe(xml);
  });
});

describe("camtOhnePlatzhalter", () => {
  const saldo = { date: new Date(2026, 9, 5), currency: "XXX", value: 0 };
  const umsatz = (ref: string) => ({ bankReference: ref, amount: 1 }) as Transaction;
  const auszug = (...refs: string[]): Auszug => ({ number: "R1", openingBalance: saldo, closingBalance: saldo, transactions: refs.map(umsatz) });

  it("nimmt Salden und nicht gebuchte Umsätze heraus, lässt leere Berichte weg und Berichte mit Saldo, wie sie sind", () => {
    const mitSaldo = auszug("A");
    expect(
      camtOhnePlatzhalter(
        [auszug("B", "C"), mitSaldo, auszug(), auszug("D")],
        [
          { saldo: false, umsaetze: [{ gebucht: false }, { gebucht: true }] },
          { saldo: true, umsaetze: [] },
          { saldo: false, umsaetze: [] },
          { saldo: false, umsaetze: [{ gebucht: false }] },
        ],
      ),
    ).toEqual([{ number: "R1", transactions: [umsatz("C")] }, mitSaldo]);
  });

  it("wirft, wenn lib-fints andere Berichte oder Umsätze gelesen hat als Haben", () => {
    const einer = { saldo: false, umsaetze: [{ gebucht: true }] };
    expect(() => camtOhnePlatzhalter([auszug("A"), auszug("B")], [einer])).toThrow("nicht jeden Umsatz");
    expect(() => camtOhnePlatzhalter([auszug()], [einer])).toThrow("nicht jeden Umsatz");
  });
});
