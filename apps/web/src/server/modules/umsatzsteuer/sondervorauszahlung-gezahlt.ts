import { ACCOUNTS, gezahlteSondervorauszahlungen, kalenderjahr, kalenderjahrZeitraum, type Cents, type DauerfristSetting } from "@haben/core";
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { loadFrequencies } from "./zeitraum.ts";

/**
 * Jahre ab dem Vorjahr von `year`, deren Sondervorauszahlung gezahlt ist: Buchungen auf dem Konto
 * „Umsatzsteuer-Vorauszahlungen 1/11“, zugeordnet mit `gezahlteSondervorauszahlungen` (#2788). Aufgehobene Buchungen und
 * ihre Gegenbuchungen fallen weg: Das Geld ging dann nicht für sie an das Finanzamt. Eine Erstattung allein ist keine Zahlung.
 */
export async function ladeGezahlteSondervorauszahlungen(year: number, dauerfrist: readonly DauerfristSetting[], q: Db | Tx): Promise<Set<number>> {
  const l = schema.journalLines;
  const e = schema.journalEntries;
  const aufKonto = (kontenrahmen: keyof typeof ACCOUNTS) => and(eq(e.kontenrahmen, kontenrahmen), eq(l.account, ACCOUNTS[kontenrahmen].sondervorauszahlung));
  const buchungen = await q
    .select({ date: e.date, debit: l.debit, credit: l.credit })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(
      and(
        gte(e.date, kalenderjahrZeitraum(year - 1).von),
        or(aufKonto("SKR03"), aufKonto("SKR04")),
        isNull(e.reversesId),
        sql`not exists (select 1 from journal_entries r where r.reverses_id = ${e.id})`,
      ),
    );
  const zahlungen = new Map<number, Cents>();
  for (const jahr of new Set(buchungen.filter((b) => b.debit > 0).map((b) => kalenderjahr(b.date)))) {
    const imJahr = buchungen.filter((b) => kalenderjahr(b.date) === jahr);
    zahlungen.set(
      jahr,
      imJahr.reduce((summe, b) => summe + b.debit - b.credit, 0),
    );
  }
  const { bundesland, foundedOn } = await loadCompany(q);
  return gezahlteSondervorauszahlungen({ zahlungen, dauerfrist, frequencies: await loadFrequencies(q), bundesland, foundedOn });
}
