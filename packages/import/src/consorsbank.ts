import type { Cents } from "@haben/core";
import { applyStatedBalance, counterpartyIbanOf, finish, indexed, optional, pendingWarning, requireAmount, type Tx } from "./common.ts";
import { isBlankRow } from "./csv.ts";
import { Columns } from "./table.ts";
import { normalizeText, parseDate, parseGermanAmount, requireDate } from "./text.ts";
import type { ParsedStatement } from "./types.ts";

/*
 * Consorsbank (Marke der BNP Paribas S.A. Niederlassung Deutschland) exportiert die Umsatzübersicht als Semikolon-CSV
 * (UTF-8 mit BOM): ein Kopfblock mit Kontonummer, Inhaber, Exportdatum und dem Saldo samt Währung und Datum, danach die
 * Tabelle der Umsätze. Die eigene IBAN nennt die Datei nicht, nur die Kontonummer; das Konto wird deshalb vor dem Import
 * angelegt und gewählt (wie bei N26 und C24).
 *
 * Bekannt sind zwei Spaltenvarianten:
 *  - zwölf Spalten mit Abschnittszeilen („Allgemeine Informationen“, „Kontostand“, „Kontoumsätze“) und zusätzlich
 *    „Kategorie“, „Stichwörter“ und „Umsatz geteilt“ (Export „Umsatzübersicht“ aus dem Online-Banking);
 *  - neun Spalten ohne Abschnittszeilen und ohne die drei Zusatzspalten (Formatquelle:
 *    https://github.com/Ralphovi/ofxstatement-consorsbank).
 *
 * Kopfblock und Tabelle werden deshalb über ihre Spaltennamen gelesen, nicht über feste Positionen. Vorgemerkte Umsätze
 * tragen „vorgemerkt“ in Valuta (oder Buchung) und werden übersprungen; die Spalte „IBAN“ enthält teils „n/a“ oder
 * Händlernummern, sodass nur eine IBAN mit gültiger Prüfziffer übernommen wird. Der Saldo aus dem Kopfblock gilt über
 * applyStatedBalance als Endsaldo, wenn sein Datum zum Zeitraum der gebuchten Umsätze passt.
 */
export function isConsorsbankHeader(c: Columns): boolean {
  return c.has("buchung") && c.has("valuta") && c.has("senderempfänger") && c.has("betrag") && c.has("währung");
}

interface Header {
  stated?: { date: string; amount: Cents };
  currency?: string;
}

/** Saldo und Stichtag aus dem Kopfblock über die Spaltennamen lesen. */
function readHeader(rows: string[][]): Header {
  const header: Header = {};
  rows.forEach((cells, i) => {
    const c = new Columns(cells);
    if (header.stated !== undefined || !c.has("saldo") || !c.has("datum")) return;
    const values = rows[i + 1] ?? [];
    const amount = parseGermanAmount(c.getter("saldo")(values));
    const date = parseDate(c.getter("datum")(values));
    const currency = normalizeText(c.getter("währungfürsaldo", "währung")(values)).toUpperCase();
    if (currency) header.currency = currency;
    if (date && amount !== null) header.stated = { date, amount };
  });
  return header;
}

export function parseConsorsbank(rows: string[][], headerRow: number): ParsedStatement {
  const header = readHeader(rows.slice(0, headerRow));
  const c = new Columns(rows[headerRow]!);
  const bookingDate = c.getter("buchung");
  const valueDate = c.getter("valuta");
  const party = c.getter("senderempfänger");
  const iban = c.getter("iban");
  const kind = c.getter("buchungstext");
  const purpose = c.getter("verwendungszweck");
  const amount = c.getter("betrag");
  const currency = c.getter("währung");

  const list: Tx[] = [];
  let pending = 0;
  rows.slice(headerRow + 1).forEach((row, i) => {
    if (isBlankRow(row)) return;
    const where = `Zeile ${headerRow + i + 2}`;
    const booking = bookingDate(row);
    const valuta = valueDate(row);
    if (/^vorgemerkt$/i.test(booking) || /^vorgemerkt$/i.test(valuta)) {
      pending++;
      return;
    }
    list.push({
      bookingDate: requireDate(booking, where),
      valueDate: parseDate(valuta) ?? undefined,
      amount: requireAmount(parseGermanAmount(amount(row)), amount(row), where),
      currency: normalizeText(currency(row)).toUpperCase() || "EUR",
      counterpartyName: normalizeText(party(row)),
      counterpartyIban: counterpartyIbanOf(iban(row)),
      purpose: normalizeText(purpose(row)),
      type: optional(normalizeText(kind(row))),
    });
  });

  const statement: ParsedStatement = {
    format: "consorsbank-csv",
    currency: header.currency || "EUR",
    transactions: indexed(list),
    warnings: pendingWarning(pending),
  };
  applyStatedBalance(statement, header.stated);
  return finish(statement);
}
