import { describe, expect, it } from "vitest";
import { camtBerichte } from "./camt-berichte.ts";
import { camtMangel, camtMitPlatzhalter } from "./camt-ohne-saldo.ts";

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

describe("camtMangel", () => {
  it("nennt Bericht, Umsatz und Feld", () => {
    const berichte = camtBerichte([nachricht(bericht(BUCHUNG)), nachricht(bericht(BUCHUNG + BUCHUNG.replace("CRDT", "")))]);
    expect(camtMangel(berichte ?? [])).toBe("CAMT ohne gebuchten Saldo, Umsatz 2 in Bericht 2: CdtDbtInd fehlt oder ist nicht lesbar");
  });

  it.each([
    ["Ntry", "<Ntry></Ntry>"],
    ["Sts", status("<Sts><Cd>XXXX</Cd></Sts>")],
    ["Sts", status("<Sts/>")],
    ["Amt", BUCHUNG.replace("10.00", "")],
    ["Amt", BUCHUNG.replace("10.00", "10,00")],
    ["Amt", BUCHUNG.replace("10.00", "-10.00")],
    ["Amt", BUCHUNG.replace("10.00", "&zehn;")],
    ["CdtDbtInd", BUCHUNG.replace("CRDT", "HABEN")],
    ["BookgDt", BUCHUNG.replace("2026-10-05", "2026-02-30")],
    ["BookgDt", BUCHUNG.replace("2026-10-05", "05.10.2026")],
    ["ValDt", BUCHUNG.replaceAll("BookgDt", "ValDt").replace("2026-10-05", "2026-02-30")],
  ])("beanstandet %s in %s", (feld, buchung) => {
    expect(mangel(buchung)).toBe(`CAMT ohne gebuchten Saldo, Umsatz 1 in Bericht 1: ${feld} fehlt oder ist nicht lesbar`);
  });

  it("prüft auch Berichte, die nur einen Anfangs- oder verfügbaren Saldo nennen", () => {
    const ohneBetrag = BUCHUNG.replace("10.00", "");
    for (const art of ["OPBD", "CLAV"]) expect(mangel(SALDO.replace("CLBD", art) + ohneBetrag)).toContain("Amt fehlt");
    expect(mangel(SALDO + ohneBetrag)).toBeUndefined();
  });

  it("beanstandet weder vollständige noch nicht gebuchte Umsätze noch Berichte mit gebuchtem Saldo", () => {
    expect(mangel(BUCHUNG)).toBeUndefined();
    // Statt des Buchungstags gilt die Wertstellung
    expect(mangel(BUCHUNG.replace(/<BookgDt>.*<\/BookgDt>/, ""))).toBeUndefined();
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
