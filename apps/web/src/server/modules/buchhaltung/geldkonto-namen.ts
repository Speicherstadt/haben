import { geldkontoNamen, mitGeldkontoName, type Kontenrahmen } from "@haben/core";
import { isNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/*
 * Namen der Konten aus „Bank“ an ihren Geldkonten (#3761), nur zur Anzeige und bei jedem Aufruf neu gelesen: Ein
 * umbenanntes Konto heißt auch an alten Buchungen so. Exporte nehmen weiter accountName.
 */

/** Je Kontenrahmen Nummer → Name; ein ausgeschlossenes Konto (#462) gehört nicht zur Firma */
export async function loadGeldkontoNamen(): Promise<Record<Kontenrahmen, Map<string, string>>> {
  const a = schema.bankAccounts;
  const konten = await db
    .select({ name: a.name, ledgerIndex: a.ledgerIndex, bankLedgerIndex: a.bankLedgerIndex, cardClearingAccount: a.cardClearingAccount })
    .from(a)
    .where(isNull(a.excludedAt));
  return { SKR03: geldkontoNamen("SKR03", konten), SKR04: geldkontoNamen("SKR04", konten) };
}

/** Zeilen einer Liste mit dem Namen des Kontos aus „Bank“ hinter der Bezeichnung */
export async function mitGeldkontoNamen<T extends { kontenrahmen: Kontenrahmen; account: string; name: string }>(rows: T[]): Promise<T[]> {
  const namen = await loadGeldkontoNamen();
  return rows.map((row) => ({ ...row, name: mitGeldkontoName(row.name, namen[row.kontenrahmen].get(row.account)) }));
}
