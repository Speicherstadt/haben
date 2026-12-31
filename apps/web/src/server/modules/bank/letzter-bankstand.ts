import { lueckenlosBis } from "@haben/import";
import { and, between, desc, eq, gt, isNotNull, ne, or, sql } from "drizzle-orm";
import type { LetzterBankstand } from "../../../lib/letzter-bankstand.ts";
import { bankDuplicateProposalEligibleSql, echterImport, separateDuplicateFetchesSql } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { abgedecktBis, lieferungen, reichtBis, saldoBis, ungefiltert, vollstaendigBis } from "./import-abdeckung.ts";
import { FORMAT_VON_HAND } from "./von-hand.ts";

/*
 * Rückfall auf den letzten Kontostand der Bank, wenn der neueste Import keinen nennt (#4343). Haben rechnet die Umsätze danach
 * ein, solange zwischen den Importen nichts fehlt; nach einer Lücke bleibt der Stand der Bank mit seinem Tag stehen.
 */

const i = schema.bankImports;
const t = schema.bankTransactions;

/** Der jüngste Import des Kontos mit Endsaldo */
async function letzterEndsaldo(bankAccountId: string) {
  const [zeile] = await db
    .select({ id: i.id, von: i.periodFrom, bis: saldoBis, anfang: i.openingBalance, ende: i.closingBalance })
    .from(i)
    .where(and(eq(i.bankAccountId, bankAccountId), isNotNull(i.closingBalance), isNotNull(i.periodTo)))
    .orderBy(desc(saldoBis), desc(i.createdAt))
    .limit(1);
  return zeile && { ...zeile, ende: zeile.ende! };
}

type Endsaldo = NonNullable<Awaited<ReturnType<typeof letzterEndsaldo>>>;

/**
 * Bis zu welchem Tag ein Import alles Gebuchte enthält, null bei fehlenden Umsätzen. Beim Abruf über Enable Banking und Vivid bleibt
 * der `checkpoint` vor einem vorgemerkten Umsatz stehen; der gehört nicht zum Kontostand, und Gebuchtes ist bis zum Ende da. Er
 * bleibt auch vor einem Umsatz in fremder Währung oder mit unbekanntem Status stehen; den nennt die Meldung am Import.
 */
const gebuchtBis = sql<string | null>`case
  when ${i.format} in ('enablebanking', 'vivid') then ${reichtBis}
  when ${ungefiltert} and ${vollstaendigBis} is not null then ${abgedecktBis}
end`;

/**
 * Ob ein Import weiter reicht, als die Umsätze seit dem Endsaldo ohne Lücke da sind. Ein gefilterter Export und ein Abruf, der noch
 * nicht vollständig ist, schließen keine Lücke; Umsätze von Hand sagen nichts über die übrigen und lassen keine. Nennt eine Datei
 * ihren Beginn nicht, gilt ihr erster Umsatz (`vonGenannt`): Ein Kontostand, dem ein Auszug fehlt, wäre falsch.
 */
async function hatLuecke(bankAccountId: string, bank: Endsaldo): Promise<boolean> {
  const danach = await db
    .select({ von: i.periodFrom, bis: gebuchtBis, reichtBis, anfang: i.openingBalance, ende: i.closingBalance })
    .from(i)
    .leftJoin(lieferungen, eq(lieferungen.importId, i.id))
    .where(and(eq(i.bankAccountId, bankAccountId), echterImport, ne(i.format, FORMAT_VON_HAND), sql`${reichtBis} > ${bank.bis}`));
  const zeitraeume = danach.flatMap(({ bis, ...z }) => (bis === null ? [] : [{ ...z, bis, vonGenannt: true }]));
  const lueckenlos = lueckenlosBis([{ ...bank, vonGenannt: true }, ...zeitraeume], bank.bis) ?? bank.bis;
  return danach.some((z) => z.reichtBis > lueckenlos);
}

/** Der Umsatz steht unter anderem Datum oder Text schon im Endsaldo: Nicht er trägt den Dublettenvermerk, sondern der ältere */
const schonImEndsaldo = (bank: Endsaldo) => sql`exists (
  select 1 from bank_duplicate_reviews dupe
    join bank_transactions vorher on vorher.id = dupe.transaction_id
    join bank_imports d on d.id = vorher.import_id
    join bank_imports e on e.id = ${bank.id}
    left join bank_duplicate_decisions x on x.id = haben_active_bank_duplicate_decision(dupe.id)
  where dupe.original_transaction_id = ${t.id} and vorher.booking_date <= ${bank.bis} and d.created_at <= e.created_at
    and (x.decision = 'duplicate' or (x.id is null and not dupe.manual and ${separateDuplicateFetchesSql})))`;

/**
 * Umsätze, die der Endsaldo nicht enthält, ohne Dubletten und offenen Verdacht: was ein späterer Import noch zu seinem Zeitraum
 * brachte und, wenn danach nichts fehlt, alle nach seinem Tag. Ein Abruf am Vormittag kennt den Umsatz vom Nachmittag nicht. Aus
 * einem anderen Format zählt bis zu diesem Tag nichts: Dort erkennt der Import einen schon bekannten Umsatz nicht sicher wieder.
 */
async function umsaetzeNach(bankAccountId: string, bank: Endsaldo, luecke: boolean): Promise<{ summe: number; anzahl: number }> {
  const nachgekommen = and(
    between(t.bookingDate, bank.von ?? bank.bis, bank.bis),
    sql`${t.importId} in (select d.id from bank_imports d join bank_imports e on e.id = ${bank.id}
      where d.bank_account_id = e.bank_account_id and d.format = e.format and d.created_at > e.created_at)`,
  );
  const [zeile] = await db
    .select({ summe: sql<string>`coalesce(sum(${t.amount}), 0)`, anzahl: sql<number>`count(*)::int` })
    .from(t)
    .where(
      and(
        eq(t.bankAccountId, bankAccountId),
        luecke ? nachgekommen : or(gt(t.bookingDate, bank.bis), nachgekommen),
        bankDuplicateProposalEligibleSql,
        sql`not ${schonImEndsaldo(bank)}`,
      ),
    );
  return { summe: Number(zeile?.summe ?? 0), anzahl: zeile?.anzahl ?? 0 };
}

/** null, wenn noch kein Import des Kontos einen Endsaldo nannte */
export async function letzterBankstand(bankAccountId: string): Promise<LetzterBankstand | null> {
  const bank = await letzterEndsaldo(bankAccountId);
  if (!bank) return null;
  const luecke = await hatLuecke(bankAccountId, bank);
  const { summe, anzahl } = await umsaetzeNach(bankAccountId, bank, luecke);
  return { stand: bank.ende + summe, vom: bank.bis, danach: luecke ? "luecke" : anzahl > 0 ? "eingerechnet" : "nichts" };
}
