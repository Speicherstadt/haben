import { describe, expect, it } from "vitest";
import { parseCamt053 } from "./camt.ts";

const umsatz = ({ ccy = 'Ccy="USD"', betrag = "10.00", name = "Muster", zweck = "Miete" } = {}) =>
  `<Ntry><Amt ${ccy}>${betrag}</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-10-05</Dt></BookgDt><NtryDtls><TxDtls><RltdPties><Dbtr><Nm>${name}</Nm></Dbtr></RltdPties><RmtInf><Ustrd>${zweck}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;
const datei = (umsaetze: string, kopf = "", namensraum = "") =>
  `${kopf}<Document${namensraum}><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>${umsaetze}</Stmt></BkToCstmrStmt></Document>`;
const DTD = '<?xml version="1.0"?><!DOCTYPE Document [<!ENTITY w "USD"><!ENTITY f "Muster GmbH">]>';

describe("XML einer CAMT-Datei", () => {
  it.each([
    [
      "CDATA in Name und Zweck",
      datei(umsatz({ name: "<![CDATA[Müller & Söhne <GmbH>]]>", zweck: "<![CDATA[A & B &amp;]]>" })),
      "Müller & Söhne <GmbH>",
      "A & B &amp;",
    ],
    ["benannte Entities", datei(umsatz({ name: "Müller &amp; Söhne", zweck: "&lt;A&gt; &quot;B&quot; &apos;C&apos;" })), "Müller & Söhne", "<A> \"B\" 'C'"],
    ["numerische Entity in der Währung", datei(umsatz({ ccy: 'Ccy="U&#83;D"' })), "Muster", "Miete"],
    ["eigene Entities aus dem DOCTYPE", datei(umsatz({ ccy: 'Ccy="&w;"', name: "&f;" }), DTD), "Muster GmbH", "Miete"],
    ["fremde Attribute neben der Währung", datei(umsatz({ ccy: 'Art="&amp;&#252;" Ccy="USD"' }).replace("<Nm>", '<Nm lang="de">')), "Muster", "Miete"],
    [
      "Präfix an Knoten und Währung",
      datei(umsatz({ ccy: 'c:Ccy="USD"' }), "", ' xmlns="urn:c"')
        .replace(/<(\/?)(\w)/g, "<$1c:$2")
        .replace("xmlns=", "xmlns:c="),
      "Muster",
      "Miete",
    ],
  ])("liest %s", (_, xml, counterpartyName, purpose) => {
    expect(parseCamt053(xml).transactions).toMatchObject([{ amount: 1000, currency: "USD", counterpartyName, purpose }]);
  });

  it("liest 5000 Umsätze vollständig und in der Reihenfolge der Datei", () => {
    const viele = Array.from({ length: 5000 }, (_, i) => umsatz({ betrag: `${i + 1}.00`, zweck: `Rechnung ${i + 1}` })).join("");
    const { transactions } = parseCamt053(datei(viele));
    expect(transactions).toHaveLength(5000);
    expect(transactions.reduce((summe, t) => summe + t.amount, 0)).toBe((5000 * 5001 * 100) / 2);
    expect(transactions.at(-1)).toMatchObject({ index: 4999, amount: 500_000, currency: "USD", purpose: "Rechnung 5000" });
  });

  describe.each(["", ' Art="x"'])("leeres Element, Attribut: %j", (attribut) => {
    const leer = (name: string) => `<${name}${attribut}></${name}>`;
    const posten = (richtung: string, text: string) => `<TxDtls><Amt Ccy="EUR">1.50</Amt>${richtung}${text}</TxDtls>`;
    const sammler = ({ status = "", richtung = "", text = "" }) =>
      datei(
        `<Ntry><Amt Ccy="EUR">3.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>${status}<BookgDt><Dt>2026-10-05</Dt></BookgDt><NtryDtls>${posten(richtung, text).repeat(2)}</NtryDtls><AddtlNtryInf>Sammler</AddtlNtryInf></Ntry>`,
      );

    it("gilt wie ein fehlendes", () => {
      const ergebnis = parseCamt053(sammler({ status: leer("Sts"), text: `<RmtInf>${leer("Ustrd")}</RmtInf>${leer("AddtlTxInf")}` }));
      expect(ergebnis).toEqual(parseCamt053(sammler({})));
      expect(ergebnis.transactions.map((t) => t.amount)).toEqual([-150, -150]);
    });

    it("ist als Richtung eines Postens ungültig", () => {
      expect(() => parseCamt053(sammler({ richtung: leer("CdtDbtInd") }))).toThrow("Ungültige Richtung „“ (Auszug 1, Umsatz 1)");
    });
  });
});
