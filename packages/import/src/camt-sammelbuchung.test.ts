import { describe, expect, it } from "vitest";
import { parseCamt053 } from "./camt.ts";

const posten = (betrag: string | undefined, zweck: string) =>
  `<TxDtls>${betrag === undefined ? "" : `<Amt Ccy="EUR">${betrag}</Amt>`}<RmtInf><Ustrd>${zweck}</Ustrd></RmtInf></TxDtls>`;
const lesen = (details: string, { kontoWaehrung = "EUR", ccy = ' Ccy="EUR"', text = "" } = {}) =>
  parseCamt053(
    `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Id>1</Id><Acct><Id><IBAN>DE02120300000000202051</IBAN></Id><Ccy>${kontoWaehrung}</Ccy></Acct><Ntry><Amt${ccy}>30.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-10-05</Dt></BookgDt><NtryDtls>${details}</NtryDtls><AddtlNtryInf>${text}</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`,
  );

describe("CAMT-Sammelbuchung", () => {
  it("warnt nur, wenn die Einzelbeträge nicht den Gesamtbetrag ergeben", () => {
    const falsch = lesen(posten("10.00", "A") + posten("19.99", "B"));
    expect(falsch.transactions.map((t) => t.amount)).toEqual([-1000, -1999]);
    expect(falsch.warnings).toEqual(["Sammelbuchung: Einzelbeträge ergeben nicht den Gesamtbetrag (Auszug 1, Umsatz 1)."]);
    expect(lesen(posten("10.00", "A") + posten("20.00", "B")).warnings).toEqual([]);
  });

  it("bleibt ein Umsatz mit allen Verwendungszwecken, wenn einem Posten der Betrag fehlt", () => {
    const s = lesen(posten("10.00", "Rechnung 1") + posten(undefined, "") + posten("20.00", "Rechnung 2"));
    expect(s.transactions.map((t) => [t.amount, t.purpose])).toEqual([[-3000, "Rechnung 1 Rechnung 2"]]);
  });

  it("nimmt für einen Posten ohne Verwendungszweck den Text des Eintrags", () => {
    expect(lesen(posten("10.00", "") + posten("20.00", "B"), { text: "Sammler" }).transactions.map((t) => t.purpose)).toEqual(["Sammler", "B"]);
  });

  it("nimmt die Währung am Betrag des Umsatzes, sonst die des Kontos", () => {
    expect(lesen("", { ccy: ' Ccy="CHF"' }).transactions[0]!.currency).toBe("CHF");
    expect(lesen("", { ccy: "", kontoWaehrung: "USD" }).transactions[0]!.currency).toBe("USD");
  });
});
