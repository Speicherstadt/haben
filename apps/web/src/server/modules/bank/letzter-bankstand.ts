import { lueckenlosBis, nenntBeginn } from "@haben/import";
import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import type { LetzterBankstand } from "../../../lib/letzter-bankstand.ts";
import { bankDuplicateConfirmedSql, echterImport } from "../../db/bank-open.ts";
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
 * Ob ein Import weiter reicht, als die Umsätze seit dem Endsaldo ohne Lücke da sind. Ein gefilterter Export und ein Abruf, der noch
 * nicht vollständig ist, schließen keine Lücke; Umsätze von Hand sagen nichts über die übrigen und lassen keine.
 */
async function hatLuecke(bankAccountId: string, bank: Endsaldo): Promise<boolean> {
  const danach = await db
    .select({
      format: i.format,
      von: i.periodFrom,
      bis: abgedecktBis,
      reichtBis,
      vollstaendig: sql<boolean>`${ungefiltert} and ${vollstaendigBis} is not null`,
      anfang: i.openingBalance,
      ende: i.closingBalance,
    })
    .from(i)
    .where(and(eq(i.bankAccountId, bankAccountId), echterImport, ne(i.format, FORMAT_VON_HAND), sql`${reichtBis} > ${bank.bis}`));
  const zeitraeume = danach.filter((z) => z.vollstaendig).map((z) => ({ ...z, vonGenannt: nenntBeginn(z.format) }));
  const lueckenlos = lueckenlosBis([{ ...bank, vonGenannt: true }, ...zeitraeume], bank.bis) ?? bank.bis;
  return danach.some((z) => z.reichtBis > lueckenlos);
}

/**
 * Umsätze nach dem Endsaldo ohne bestätigte Dubletten. Vom Tag des Endsaldos zählt, was erst ein späterer Import brachte: Ein Abruf
 * am Vormittag kennt den Umsatz vom Nachmittag noch nicht.
 */
async function umsaetzeNach(bankAccountId: string, bank: Endsaldo): Promise<{ summe: number; anzahl: number }> {
  const spaeter = sql`${t.bookingDate} > ${bank.bis} or (${t.bookingDate} = ${bank.bis} and ${t.createdAt} > (select e.created_at from bank_imports e where e.id = ${bank.id}))`;
  const [zeile] = await db
    .select({ summe: sql<string>`coalesce(sum(${t.amount}), 0)`, anzahl: sql<number>`count(*)::int` })
    .from(t)
    .where(and(eq(t.bankAccountId, bankAccountId), ne(t.importId, bank.id), sql`(${spaeter})`, sql`not ${bankDuplicateConfirmedSql}`));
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
