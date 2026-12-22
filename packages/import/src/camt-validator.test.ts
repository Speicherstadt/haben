import { laufzeitVerhaeltnis, UNGEWOEHNLICHES_XML } from "@haben/core/laufzeit-vergleich";
import { describe, expect, it } from "vitest";
import { parseCamt053 } from "./camt.ts";
import { StatementParseError } from "./errors.ts";

/**
 * Hochgeladene CAMT-Dateien prüft XMLValidator von fast-xml-parser (camt.ts, parseXml). Bis 5.12.0 sucht er bei einer
 * langen Folge von Leerzeichen vor einem „=“ in einem Tag quadratisch: 100 000 Leerzeichen brauchten über 10 s, eine
 * Datei mit 5 MB hielte den Server für Stunden fest. 5.12.1 sucht linear (Release Notes von lib-fints 1.7.0, „security:
 * update fast-xml-parser to 5.12.1“).
 */
it("lehnt eine CAMT-Datei mit 100 000 Leerzeichen vor einem „=“ in einem Tag in unter einer Sekunde ab", () => {
  const xml = `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><a${" ".repeat(100_000)}=></a></Document>`;
  const start = performance.now();

  expect(() => parseCamt053(xml)).toThrow(StatementParseError);
  expect(performance.now() - start).toBeLessThan(1000);
}, 120_000);

describe("ungewöhnlich aufgebaute CAMT-Datei", () => {
  const auszug = (zusatz: string) =>
    `<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct><Ntry><Amt Art="x" Ccy="USD">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-10-05</Dt></BookgDt></Ntry>${zusatz}</Stmt></BkToCstmrStmt></Document>`;

  it.each(UNGEWOEHNLICHES_XML)("liest sie mit %s nicht viel langsamer und mit demselben Ergebnis", (_, ungewoehnlich, gewoehnlich) => {
    expect(parseCamt053(auszug(ungewoehnlich))).toEqual(parseCamt053(auszug("")));
    expect(parseCamt053(auszug(ungewoehnlich)).transactions).toMatchObject([{ amount: -1000, currency: "USD" }]);
    expect(laufzeitVerhaeltnis(parseCamt053, auszug(ungewoehnlich), auszug(gewoehnlich))).toBeLessThan(10);
  });

  it("liest die Buchungsart einer Sammelbuchung nur einmal, nicht je Posten", () => {
    const sammler = (leerraum: number) => {
      const code = `<BkTxCd><Prtry><Cd><![CDATA[${" ".repeat(leerraum)}NTRF]]></Cd></Prtry></BkTxCd>`;
      const posten = '<TxDtls><Amt Ccy="EUR">0.01</Amt></TxDtls>'.repeat(5000);
      return auszug(
        `<Ntry><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-10-05</Dt></BookgDt>${code}<NtryDtls>${posten}</NtryDtls></Ntry>`,
      );
    };
    expect(parseCamt053(sammler(1_000_000))).toEqual(parseCamt053(sammler(0)));
    expect(parseCamt053(sammler(0)).transactions.at(-1)?.type).toBe("NTRF");
    expect(laufzeitVerhaeltnis(parseCamt053, sammler(1_000_000), sammler(0))).toBeLessThan(10);
  });
});
