import { accountIbanOf, type BalanceRow, balancesOf, counterpartyIbanOf, finish, indexed, optional, requireAmount } from "./common.ts";
import { isBlankRow } from "./csv.ts";
import { Columns } from "./table.ts";
import { normalizeIban, normalizeText, parseDate, parseGermanAmount, requireDate } from "./text.ts";
import type { ParsedStatement } from "./types.ts";

/*
 * Volks- und Raiffeisenbanken exportieren die Umsätze aus dem Online-Banking als Semikolon-CSV (UTF-8 mit BOM, CRLF), ohne
 * Kopfblock, 18 Spalten: Bezeichnung, IBAN, BIC und Bankname des Auftragskontos, Buchungstag, Valutadatum, Name, IBAN und
 * BIC des Zahlungsbeteiligten, Buchungstext, Verwendungszweck, Betrag mit Vorzeichen, Waehrung, Saldo nach Buchung,
 * Bemerkung, Gekennzeichneter Umsatz, Glaeubiger ID, Mandatsreferenz (#2496, Beispieldateien der Volksbank Raiffeisenbank
 * Nordoberpfalz; eine offizielle Beschreibung lag nicht vor). Die neueste Buchung steht oben.
 *
 * Die eigene IBAN steht in jeder Zeile („IBAN Auftragskonto“), der Kontostand nach jeder Buchung in „Saldo nach Buchung“.
 * Salden übernimmt Haben nur, wenn diese Spalte lückenlos aufgeht (wie bei der ING). „Bemerkung“ und „Gekennzeichneter
 * Umsatz“ sind Notiz und Markierung aus dem Online-Banking und gehen nicht in den Umsatz ein. Vorgemerkte Umsätze waren in
 * den Beispieldateien nicht enthalten, und das Format hat keine Spalte dafür.
 */
export function isVolksbankHeader(c: Columns): boolean {
  return c.has("ibanauftragskonto") && c.has("buchungstag") && c.has("namezahlungsbeteiligter") && c.has("saldonachbuchung") && c.has("betrag");
}

export function parseVolksbank(rows: string[][], headerRow: number): ParsedStatement {
  const c = new Columns(rows[headerRow]!);
  const accountName = c.getter("bezeichnungauftragskonto");
  const ownIban = c.getter("ibanauftragskonto");
  const bookingDate = c.getter("buchungstag");
  const valueDate = c.getter("valutadatum");
  const name = c.getter("namezahlungsbeteiligter");
  const iban = c.getter("ibanzahlungsbeteiligter");
  const kind = c.getter("buchungstext");
  const purpose = c.getter("verwendungszweck");
  const amount = c.getter("betrag");
  const currency = c.getter("waehrung");
  const balance = c.getter("saldonachbuchung");
  const creditorId = c.getter("glaeubigerid");
  const mandate = c.getter("mandatsreferenz");

  const data = rows
    .slice(headerRow + 1)
    .map((row, i) => ({ row, where: `Zeile ${headerRow + i + 2}` }))
    .filter(({ row }) => !isBlankRow(row));
  const accountIban = accountIbanOf(data.map(({ row }) => normalizeIban(ownIban(row))));

  const list: BalanceRow[] = data.map(({ row, where }) => ({
    tx: {
      bookingDate: requireDate(bookingDate(row), where),
      valueDate: parseDate(valueDate(row)) ?? undefined,
      amount: requireAmount(parseGermanAmount(amount(row)), amount(row), where),
      currency: normalizeText(currency(row)).toUpperCase() || "EUR",
      counterpartyName: normalizeText(name(row)),
      counterpartyIban: counterpartyIbanOf(iban(row), accountIban),
      purpose: normalizeText(purpose(row)),
      type: optional(normalizeText(kind(row))),
      creditorId: optional(normalizeText(creditorId(row))),
      mandateReference: optional(normalizeText(mandate(row))),
    },
    balance: parseGermanAmount(balance(row)),
  }));

  const statement: ParsedStatement = {
    format: "volksbank-csv",
    accountIban,
    accountName: optional(normalizeText(data[0] ? accountName(data[0].row) : "")),
    currency: "EUR",
    transactions: indexed(list.map((r) => r.tx)),
    warnings: [],
  };
  const balances = balancesOf(list);
  if (balances) {
    statement.openingBalance = balances.opening;
    statement.closingBalance = balances.closing;
  } else if (list.length > 0) {
    statement.warnings.push("Die Spalte „Saldo nach Buchung“ geht nicht lückenlos auf; Salden werden nicht übernommen.");
  }
  return finish(statement);
}
