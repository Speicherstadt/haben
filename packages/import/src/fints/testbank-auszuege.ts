import type { FintsTestbankKonto, FintsTestbankUmsatz } from "./testbank.ts";

/**
 * Auszüge der nachgebauten FinTS-Bank (testbank.ts): MT940 für HKKAZ und CAMT.052 für HKCAZ. Die Texte bleiben ASCII, weil
 * FinTS die Länge einer Binärdatei in Bytes angibt und die Testbank sie als latin1 schreibt.
 */

function betragMt940(cents: number): string {
  const abs = Math.abs(cents);
  return `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

const yymmdd = (tag: string) => tag.slice(2).replace(/-/g, "");

/** Cent aus "1.234,56" oder "-49,99", ohne Gleitkomma */
function cents(betrag: string): number {
  const negativ = betrag.trim().startsWith("-");
  const [ganz = "0", rest = ""] = betrag.replace(/[-.\s]/g, "").split(",");
  const wert = Number(ganz) * 100 + Number(rest.padEnd(2, "0").slice(0, 2));
  return negativ ? -wert : wert;
}

export function mt940(blz: string, konto: FintsTestbankKonto, umsaetze: FintsTestbankUmsatz[], von: string, bis: string, unlesbar: boolean): string {
  const vorher = umsaetze.filter((u) => u.tag < von).reduce((s, u) => s + cents(u.betrag), 0);
  const imZeitraum = umsaetze.filter((u) => u.tag >= von && u.tag <= bis).sort((a, b) => a.tag.localeCompare(b.tag));
  const nachher = vorher + imZeitraum.reduce((s, u) => s + cents(u.betrag), 0);
  const cd = (c: number) => (c < 0 ? "D" : "C");
  const zeilen = [":20:STARTUMSE", `:25:${blz}/${konto.nummer}`, ":28C:00000/001", `:60F:${cd(vorher)}${yymmdd(von)}EUR${betragMt940(vorher)}`];
  for (const u of imZeitraum) {
    const c = cents(u.betrag);
    const zweck = `SVWZ+${u.zweck}`;
    const teile = zweck.match(/.{1,27}/g) ?? [];
    const felder = teile.map((t, i) => `?${20 + i}${t}`).join("");
    zeilen.push(`:61:${yymmdd(u.tag)}${u.tag.slice(5).replace("-", "")}${cd(c)}R${betragMt940(c)}NTRF${unlesbar ? "" : "NONREF"}//${u.ref}`);
    zeilen.push(`:86:166?00${c < 0 ? "SEPA-UEBERWEISUNG" : "SEPA-GUTSCHRIFT"}${felder}${u.iban ? `?31${u.iban}` : ""}?32${u.name.slice(0, 27)}`);
  }
  zeilen.push(`:62F:${cd(nachher)}${yymmdd(bis)}EUR${betragMt940(nachher)}`, "-");
  return zeilen.join("\r\n");
}

/** Betrag mit Punkt für ISO 20022: "-49,99" → "49.99" */
const betragCamt = (betrag: string) => betragMt940(cents(betrag)).replace(",", ".");

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Saldo (Bal) eines Berichts: OPBD Anfangs-, CLBD Endsaldo, Betrag und Soll/Haben getrennt wie in ISO 20022 */
function saldoCamt(art: "OPBD" | "CLBD", cent: number, tag: string): string {
  return (
    `<Bal><Tp><CdOrPrtry><Cd>${art}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${betragMt940(cent).replace(",", ".")}</Amt>` +
    `<CdtDbtInd>${cent < 0 ? "DBIT" : "CRDT"}</CdtDbtInd><Dt><Dt>${tag}</Dt></Dt></Bal>`
  );
}

function buchungCamt(u: FintsTestbankUmsatz): string {
  const soll = cents(u.betrag) < 0;
  const gegenpartei = soll ? "Cdtr" : "Dbtr";
  return (
    `<Ntry><Amt Ccy="EUR">${betragCamt(u.betrag)}</Amt><CdtDbtInd>${soll ? "DBIT" : "CRDT"}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>` +
    `<BookgDt><Dt>${u.tag}</Dt></BookgDt><ValDt><Dt>${u.tag}</Dt></ValDt><AcctSvcrRef>${xml(u.ref)}</AcctSvcrRef>` +
    `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>${soll ? "ICDT" : "RCDT"}</Cd><SubFmlyCd>ESCT</SubFmlyCd></Fmly></Domn></BkTxCd>` +
    `<NtryDtls><TxDtls><Refs><EndToEndId>${xml(u.ref)}</EndToEndId></Refs>` +
    `<RltdPties><${gegenpartei}><Pty><Nm>${xml(u.name)}</Nm></Pty></${gegenpartei}>${u.iban ? `<${gegenpartei}Acct><Id><IBAN>${u.iban}</IBAN></Id></${gegenpartei}Acct>` : ""}</RltdPties>` +
    `<RmtInf><Ustrd>${xml(u.zweck)}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`
  );
}

/**
 * Eine CAMT.052-Nachricht (camt.052.001.08, BkToCstmrAcctRpt) für ein Konto, wie sie die Bank je Buchungstag in HICAZ
 * schickt. `saldo` ist der Anfangssaldo („1.234,56“, true für 0,00), der Endsaldo folgt aus den Buchungen; ohne `saldo`
 * fehlen beide (Bal), wie bei Vivid Business (Speicherstadt/haben#2487, #2629). `buchungen` werden zu Ntry.
 */
export function camtBericht(iban: string, optionen: { saldo?: boolean | string; buchungen?: FintsTestbankUmsatz[]; tag?: string } = {}): string {
  const tag = optionen.tag ?? "2026-10-31";
  const { saldo, buchungen = [] } = optionen;
  const anfang = typeof saldo === "string" ? cents(saldo) : 0;
  const ende = buchungen.reduce((s, u) => s + cents(u.betrag), anfang);
  const salden = saldo ? saldoCamt("OPBD", anfang, tag) + saldoCamt("CLBD", ende, tag) : "";
  return (
    `<?xml version="1.0" encoding="ISO-8859-1"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt>` +
    `<GrpHdr><MsgId>TESTBANK-${tag}</MsgId><CreDtTm>${tag}T12:00:00</CreDtTm></GrpHdr>` +
    `<Rpt><Id>BERICHT-${tag}</Id><CreDtTm>${tag}T12:00:00</CreDtTm><Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>EUR</Ccy></Acct>` +
    `${salden}${buchungen.map(buchungCamt).join("")}</Rpt></BkToCstmrAcctRpt></Document>`
  );
}
