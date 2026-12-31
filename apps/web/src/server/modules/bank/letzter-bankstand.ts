import { lueckenlosBis } from "@haben/import";
import { and, desc, eq, gt, gte, isNotNull, ne, or, sql } from "drizzle-orm";
import type { LetzterBankstand } from "../../../lib/letzter-bankstand.ts";
import { bankDuplicateProposalEligibleSql, echterImport } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { abgedecktBis, reichtBis, ungefiltert, vollstaendigBis } from "./import-abdeckung.ts";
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
    .select({ id: i.id, von: i.periodFrom, bis: i.periodTo, anfang: i.openingBalance, ende: i.closingBalance })
    .from(i)
    .where(and(eq(i.bankAccountId, bankAccountId), isNotNull(i.closingBalance), isNotNull(i.periodTo)))
    .orderBy(desc(i.periodTo), desc(i.createdAt))
    .limit(1);
  return zeile && { ...zeile, bis: zeile.bis!, ende: zeile.ende! };
}

type Endsaldo = NonNullable<Awaited<ReturnType<typeof letzterEndsaldo>>>;

/**
 * Bis zu welchem Tag ein Import alles Gebuchte enthält, null bei fehlenden Umsätzen. Beim Abruf über Enable Banking und Vivid bleibt
 * der `checkpoint` vor einem vorgemerkten Umsatz stehen; der gehört nicht zum Kontostand, und Gebuchtes ist bis zum Ende da.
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
    .where(and(eq(i.bankAccountId, bankAccountId), echterImport, ne(i.format, FORMAT_VON_HAND), sql`${reichtBis} > ${bank.bis}`));
  const zeitraeume = danach.flatMap(({ bis, ...z }) => (bis === null ? [] : [{ ...z, bis, vonGenannt: true }]));
  const lueckenlos = lueckenlosBis([{ ...bank, vonGenannt: true }, ...zeitraeume], bank.bis) ?? bank.bis;
  return danach.some((z) => z.reichtBis > lueckenlos);
}

/**
 * Umsätze, die der Endsaldo nicht enthält, ohne Dubletten und offenen Verdacht: alle nach seinem Tag und, was erst ein späterer Import
 * zu seinem Zeitraum brachte. Ein Abruf am Vormittag kennt den Umsatz vom Nachmittag nicht, und bei FinTS reicht der Zeitraum über
 * den Tag des Kontostands hinaus.
 */
async function umsaetzeNach(bankAccountId: string, bank: Endsaldo): Promise<{ summe: number; anzahl: number }> {
  const nachgekommen = and(
    gte(t.bookingDate, bank.von ?? bank.bis),
    ne(t.importId, bank.id),
    sql`${t.createdAt} > (select e.created_at from bank_imports e where e.id = ${bank.id})`,
  );
  const [zeile] = await db
    .select({ summe: sql<string>`coalesce(sum(${t.amount}), 0)`, anzahl: sql<number>`count(*)::int` })
    .from(t)
    .where(and(eq(t.bankAccountId, bankAccountId), or(gt(t.bookingDate, bank.bis), nachgekommen), bankDuplicateProposalEligibleSql));
  return { summe: Number(zeile?.summe ?? 0), anzahl: zeile?.anzahl ?? 0 };
}

/** null, wenn noch kein Import des Kontos einen Endsaldo nannte */
export async function letzterBankstand(bankAccountId: string): Promise<LetzterBankstand | null> {
  const bank = await letzterEndsaldo(bankAccountId);
  if (!bank) return null;
  if (await hatLuecke(bankAccountId, bank)) return { stand: bank.ende, vom: bank.bis, danach: "luecke" };
  const { summe, anzahl } = await umsaetzeNach(bankAccountId, bank);
  return { stand: bank.ende + summe, vom: bank.bis, danach: anzahl > 0 ? "eingerechnet" : "nichts" };
}
