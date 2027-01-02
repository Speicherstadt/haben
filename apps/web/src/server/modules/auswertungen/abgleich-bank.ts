import { geldkonto, type Cents, type Kontenrahmen } from "@haben/core";
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, notInArray, sql } from "drizzle-orm";
import { bankOpenAmountSql } from "../../db/bank-open.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/*
 * Bank gegen Kontoauszug (#1116): je Bankkonto der Endsaldo des letzten Kontoauszugs gegen das Journal. Ein Bankkonto
 * bucht auf die Bank (SKR03 1200, SKR04 1800) oder sein eigenes Bank-Sachkonto (#1853), mehrere Konten also oft auf
 * dasselbe Sachkonto; was zu einem Konto gehört, sagen die Zuordnungen der Buchungen.
 * Verglichen wird deshalb: Anfangssaldo des ersten Auszugs mit Salden plus die im Journal gebuchten Zahlungen
 * der Umsätze bis zum Ende des letzten Auszugs mit Salden plus deren noch offener Teil (nicht zugeordnet, also nicht
 * gebucht) gegen dessen Endsaldo. Spätere Importe ohne Salden zählen nicht mit.
 * Verrechnete Umsätze (#457) sind ohne Buchung erledigt und heben sich gegenseitig auf.
 *
 * Nur Konten mit Salden im Auszug (CAMT, MT940; nicht jede CSV nennt sie), ohne private Konten (sie buchen auf
 * Privatkonten), ausgeschlossene Konten und Zahlungsdienstleister (sie nennen keinen Kontostand).
 */

export interface BankZeile {
  zeitraum: string;
  posten: string;
  journal: Cents;
  auszug: Cents;
}

/**
 * Ältere FinTS-Importe beginnen beim angefragten Tag, auch wenn die Bank erst später geliefert hat (#4348).
 * Im Anfangssaldo stecken die nachgeholten älteren Umsätze schon. Für die Wahl des ersten Auszugs zählt
 * deshalb der erste Umsatz des Imports. Von übersprungenen Dubletten ist nur die Anzahl gespeichert.
 * Bei einem vorne verkürzten Abruf sind es die jüngsten damals schon bekannten Umsätze des Zeitraums.
 * Ein reiner Endsaldo enthält den Stichtag bereits, als Anfangssaldo gilt er erst am Folgetag.
 */
function abgleichBeginn() {
  const bi = schema.bankImports;
  const imZeitraum = sql`u.bank_account_id = ${bi.bankAccountId} and u.booking_date between ${bi.periodFrom} and ${bi.periodTo}`;
  const neu = sql`(select min(u.booking_date) from bank_transactions u where ${imZeitraum} and u.import_id = ${bi.id})`;
  const wiederholt = sql`(select min(d.booking_date) from (
    select u.booking_date from bank_transactions u
    where ${imZeitraum} and u.import_id <> ${bi.id} and u.created_at <= ${bi.createdAt}
    order by u.booking_date desc limit ${bi.skipped}
  ) d)`;
  return sql<string>`case
    when ${bi.format} <> 'fints' then ${bi.periodFrom}
    when ${bi.added} = 0 and ${bi.skipped} = 0 then ${bi.periodTo} + 1
    else coalesce(least(${neu}, ${wiederholt}), ${bi.periodFrom})
  end`;
}

export async function bankZeilen(q: Db | Tx = db): Promise<BankZeile[]> {
  const ba = schema.bankAccounts;
  const bi = schema.bankImports;
  const t = schema.bankTransactions;
  // Nur Konten mit Salden im Auszug; ohne sie gibt es nichts zu vergleichen (ein Konto je Abfrage wäre bei vielen Konten zu langsam)
  const accounts = await q
    .selectDistinct({ id: ba.id, name: ba.name, ledgerIndex: ba.ledgerIndex, bankLedgerIndex: ba.bankLedgerIndex, cardClearingAccount: ba.cardClearingAccount })
    .from(ba)
    .innerJoin(bi, eq(bi.bankAccountId, ba.id))
    .where(and(isNull(ba.excludedAt), notInArray(ba.purpose, ["privat", "zahlungsdienstleister"]), isNotNull(bi.closingBalance)));
  const beginn = abgleichBeginn();
  const result: BankZeile[] = [];
  for (const account of accounts) {
    const [erster] = await q
      .select({ periodFrom: sql<string>`(${beginn})::text`, openingBalance: bi.openingBalance })
      .from(bi)
      .where(and(eq(bi.bankAccountId, account.id), isNotNull(bi.periodFrom), isNotNull(bi.openingBalance)))
      .orderBy(asc(beginn), asc(bi.createdAt))
      .limit(1);
    const [letzter] = await q
      .select({ id: bi.id, periodTo: bi.periodTo, closingBalance: bi.closingBalance })
      .from(bi)
      .where(and(eq(bi.bankAccountId, account.id), isNotNull(bi.periodTo), isNotNull(bi.closingBalance)))
      .orderBy(desc(bi.periodTo), desc(bi.createdAt))
      .limit(1);
    if (erster?.openingBalance == null || !erster.periodFrom || letzter?.closingBalance == null || !letzter.periodTo) continue;
    // Nur Umsätze, die beim letzten Auszug schon da waren: Ein späterer Import (etwa eine einzelne Zahlung als CSV) mit
    // einem Umsatz im Zeitraum steckt nicht in dessen Endsaldo. Umsätze eines Auszugs mit Salden zählen immer: Ein älterer
    // Auszug, der erst nach dem neueren importiert wird, liegt vor dessen Anfangssaldo und steckt damit in dessen Endsaldo.
    const imZeitraum = and(
      eq(t.bankAccountId, account.id),
      gte(t.bookingDate, erster.periodFrom),
      lte(t.bookingDate, letzter.periodTo),
      // In SQL verglichen: Date in JavaScript kennt nur Millisekunden, der Zeitstempel in Postgres Mikrosekunden
      sql`(${t.createdAt} <= (select created_at from bank_imports where id = ${letzter.id})
        or ${t.importId} in (select id from bank_imports where bank_account_id = ${account.id} and closing_balance is not null))`,
    );
    const [offen] = await q
      .select({ betrag: sql<string>`coalesce(sum(${bankOpenAmountSql}), 0)` })
      .from(t)
      .where(imZeitraum);
    const gebucht = await q
      .select({
        kontenrahmen: schema.journalEntries.kontenrahmen,
        account: schema.journalLines.account,
        saldo: sql<string>`sum(${schema.journalLines.debit} - ${schema.journalLines.credit})`,
      })
      .from(schema.journalLines)
      .innerJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.journalLines.entryId))
      .innerJoin(schema.allocations, and(eq(schema.journalEntries.sourceType, "allocation"), eq(schema.allocations.id, schema.journalEntries.sourceId)))
      .innerJoin(t, eq(t.id, schema.allocations.transactionId))
      .where(imZeitraum)
      .groupBy(schema.journalEntries.kontenrahmen, schema.journalLines.account);
    const bank = gebucht.filter((g) => g.account === geldkonto(g.kontenrahmen as Kontenrahmen, account)).reduce((s, g) => s + Number(g.saldo), 0);
    const journal = erster.openingBalance + bank + Number(offen!.betrag);
    if (journal !== letzter.closingBalance) {
      result.push({
        zeitraum: letzter.periodTo,
        posten: `Bankkonto „${account.name}“: Anfangssaldo, gebuchte Zahlungen und offene Umsätze gegen den Endsaldo des Kontoauszugs`,
        journal,
        auszug: letzter.closingBalance,
      });
    }
  }
  return result;
}
