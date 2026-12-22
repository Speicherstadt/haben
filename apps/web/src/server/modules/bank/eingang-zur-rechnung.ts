import { purposeContainsNumber } from "@haben/core";
import { and, gte, or, sql } from "drizzle-orm";
import { bankAccountIncludedSql, bankOpenAmountSql } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { nichtPrivat } from "./privat-kennzeichnung.ts";

/*
 * Vor einer Mahnung über die REST-API (#3562): Liegt im Bankabgleich noch ein Eingang, der die Rechnung bezahlen könnte?
 * Gezählt wird jeder offene Teil eines Zugangs seit dem Rechnungsdatum, der genau den offenen Betrag hat oder dessen
 * Verwendungszweck die Rechnungsnummer nennt, auf einem Konto im Abgleich und nicht als privat gekennzeichnet. Ein Treffer
 * zu viel kostet nur eine Mahnung, die später geht; einer zu wenig eine Mahnung an jemanden, der schon gezahlt hat.
 */
export async function eingangZurRechnungOffen(rechnung: { number: string; issueDate: string; open: number }): Promise<boolean> {
  const t = schema.bankTransactions;
  // Wie compact in packages/core/src/matching-text.ts: nur Buchstaben und Ziffern, klein
  const nummer = rechnung.number.toLowerCase().replace(/[^a-z0-9]/g, "");
  const rows = await db
    .select({ purpose: t.purpose, open: bankOpenAmountSql.mapWith(Number) })
    .from(t)
    .where(
      and(
        sql`${bankOpenAmountSql} > 0`,
        gte(t.bookingDate, rechnung.issueDate),
        nichtPrivat(),
        bankAccountIncludedSql("bank_transactions.bank_account_id"),
        // Vorauswahl in der Datenbank; ob die Nummer wirklich für sich steht, prüft purposeContainsNumber wie der Abgleich
        or(
          sql`${bankOpenAmountSql} = ${rechnung.open}`,
          nummer.length >= 3 ? sql`regexp_replace(lower(${t.purpose}), '[^a-z0-9]', '', 'g') like ${`%${nummer}%`}` : sql`false`,
        ),
      ),
    );
  return rows.some((row) => row.open === rechnung.open || purposeContainsNumber(row.purpose, rechnung.number));
}
