import { expect, it } from "vitest";
import { parseCamt053 } from "./camt.ts";

// Reihenfolge, aus der ein Umsatz seine Buchungsart nimmt
const eigene = (code: string) => `<BkTxCd><Prtry><Cd>${code}</Cd></Prtry></BkTxCd>`;
const DOMAENE = "<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>NTAV</Cd><SubFmlyCd>NTAV</SubFmlyCd></Fmly></Domn></BkTxCd>";
const ZUSATZ = "<AddtlNtryInf>Dauerauftrag</AddtlNtryInf>";

it.each([
  ["dem Posten", eigene("UMSATZ"), eigene("POSTEN"), ZUSATZ, "POSTEN"],
  ["dem Umsatz", eigene("UMSATZ"), "", ZUSATZ, "UMSATZ"],
  ["dem Text des Umsatzes", DOMAENE, "", ZUSATZ, "Dauerauftrag"],
  ["dem Code nach ISO 20022", DOMAENE, "", "", "PMNT/NTAV/NTAV"],
])("nimmt die Buchungsart aus %s", (_, umsatz, posten, zusatz, type) => {
  const eintrag = (anzahl: number) =>
    `<Ntry><Amt Ccy="EUR">${anzahl}.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-10-05</Dt></BookgDt>${umsatz}<NtryDtls>${`<TxDtls><Amt Ccy="EUR">1.00</Amt>${posten}</TxDtls>`.repeat(anzahl)}</NtryDtls>${zusatz}</Ntry>`;
  const xml = `<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>${eintrag(1)}${eintrag(2)}</Stmt></BkToCstmrStmt></Document>`;
  expect(parseCamt053(xml).transactions.map((t) => t.type)).toEqual([type, type, type]);
});
