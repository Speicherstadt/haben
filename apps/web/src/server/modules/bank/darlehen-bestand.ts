import {
  addDays,
  type Cents,
  type DarlehenAbweichung,
  type Darlehensbewegung,
  darlehenAbgleich,
  darlehenAbgleichText,
  darlehenBestandAm,
  darlehenKonto,
  gewinnermittlungImJahr,
  wirtschaftsjahrZu,
} from "@haben/core";
import { asc, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { saldenliste } from "../buchhaltung/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { today } from "../../today.ts";

/*
 * Bestand der Darlehen, heute und zu einem Datum (#325), und bei Bilanzierung der Vergleich mit dem Journal
 * (packages/core/src/darlehen-bestand.ts).
 */

type Loan = typeof schema.loans.$inferSelect;

export const restschuld = (loan: Pick<Loan, "openingBalance" | "openingDate">) => ({ betrag: loan.openingBalance, stichtag: loan.openingDate });

/**
 * Tag, an dem eine Bewegung zählt. `buchung` ist der Tag im Journal: am Umsatz das Buchungsdatum, bei einer Aufhebung und
 * einer Wiederzuordnung deren eigenes Datum (allocations.date). Bei einem Umsatz nach heute (vorgemerkt) liegt es vor dem
 * Umsatz; `bestand` zählt sie deshalb frühestens an dessen Tag. `zahlung` ist immer der Tag des Umsatzes, dort heben sich
 * Zuordnung und Aufhebung auf.
 */
const ZAEHLTAG = {
  buchung: sql`coalesce(a.date, t.booking_date)`,
  bestand: sql`greatest(a.date, t.booking_date)`,
  zahlung: sql`t.booking_date`,
} as const;

/** Auszahlungen und Tilgungen je Darlehen und Tag */
export async function darlehenBewegungen(
  ids: readonly string[],
  q: Db | Tx,
  nach: keyof typeof ZAEHLTAG = "buchung",
): Promise<Map<string, Darlehensbewegung[]>> {
  const bewegungen = new Map<string, Darlehensbewegung[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return bewegungen;
  const rows = await q.execute<{ loan_id: string; datum: string; betrag: string }>(sql`
    select a.loan_id, ${ZAEHLTAG[nach]}::text as datum, sum(a.amount)::text as betrag
      from allocations a join bank_transactions t on t.id = a.transaction_id
     where a.loan_id in ${ids} and a.loan_part in ('auszahlung', 'tilgung')
     group by 1, 2 order by 2`);
  for (const r of rows) bewegungen.get(r.loan_id)!.push({ datum: r.datum, betrag: Number(r.betrag) });
  return bewegungen;
}

const summe = (bewegungen: readonly Darlehensbewegung[]): Cents => bewegungen.reduce((s, b) => s + b.betrag, 0);

/** Bestand je Darlehen: Restschuld beim Anlegen plus Auszahlungen, minus Tilgungen (Vorzeichen wie auf dem Konto) */
export async function mitBestand<T extends Pick<Loan, "id" | "openingBalance">>(loans: readonly T[], q: Db | Tx): Promise<(T & { balance: Cents })[]> {
  const bewegt = await darlehenBewegungen(
    loans.map((l) => l.id),
    q,
  );
  return loans.map((l) => ({ ...l, balance: l.openingBalance + summe(bewegt.get(l.id)!) }));
}

const alle = (q: Db | Tx) => q.select().from(schema.loans).orderBy(asc(schema.loans.createdAt));

export async function listLoans(q: Db | Tx = db) {
  const { kontenrahmen } = await loadCompany(q);
  return (await mitBestand(await alle(q), q)).map((l) => ({ ...l, account: darlehenKonto({ geber: l.lender, laufzeit: l.term }, kontenrahmen) }));
}

/**
 * Darlehen mit dem Bestand am Ende eines Tages; null, wenn Haben das Darlehen erst danach übernommen hat. Ohne `nach` wie im
 * Journal, für den Vergleich mit Salden und Bilanz.
 */
export async function loansAt(tag: string, q: Db | Tx = db, nach: "buchung" | "bestand" = "buchung") {
  const { kontenrahmen } = await loadCompany(q);
  const loans = await alle(q);
  const bewegt = await darlehenBewegungen(
    loans.map((l) => l.id),
    q,
    nach,
  );
  return loans.map((l) => ({
    id: l.id,
    name: l.name,
    lender: l.lender,
    account: darlehenKonto({ geber: l.lender, laufzeit: l.term }, kontenrahmen),
    balance: darlehenBestandAm(restschuld(l), bewegt.get(l.id)!, tag),
  }));
}

/**
 * Darlehen gegen die Salden ihrer Konten am Ende des Tages, samt Eröffnung und Vortrag. Nur bei Bilanzierung: In der EÜR
 * bucht die Übernahme nichts, das Konto zeigt dort nur die Zahlungen seither.
 */
export async function darlehenAbweichungen(tag: string, q: Db | Tx = db): Promise<DarlehenAbweichung[]> {
  const company = await loadCompany(q);
  const einstellung = wirtschaftsjahrEinstellung(company);
  const jahr = wirtschaftsjahrZu(tag, einstellung);
  if (gewinnermittlungImJahr(company, jahr.jahr) !== "bilanz") return [];
  const loans = await loansAt(tag, q);
  if (loans.length === 0) return [];
  const salden = await saldenliste({ from: jahr.von, to: addDays(tag, 1) }, { aufgeloest: true }, q);
  // Vor der ersten Buchung, etwa am Tag vor der Eröffnung, gibt es nichts zu vergleichen
  if (salden.length === 0) return [];
  return darlehenAbgleich(
    company.kontenrahmen,
    loans.map((l) => ({ geber: l.lender, bestand: l.balance })),
    salden.filter((z) => z.kontenrahmen === company.kontenrahmen),
  );
}

/** Darlehen, wie die Seiten sie zeigen: `bestand` am Ende des Tages, null = vor der Übernahme */
export async function darlehenAmTag(tag: string) {
  const bestand = new Map((await loansAt(tag, db, "bestand")).map((l) => [l.id, l.balance]));
  return (await listLoans()).map((l) => ({ ...l, bestand: bestand.get(l.id) ?? null }));
}

/** Seite Darlehen: Bestand heute oder am Ende des gewählten Tages (null = vor der Übernahme) und was zum Journal nicht passt */
export async function darlehenAnsicht(am: string | null) {
  const tag = am ?? today();
  return {
    am,
    loans: await darlehenAmTag(tag),
    abweichungen: (await darlehenAbweichungen(tag)).map((a) => darlehenAbgleichText(a, tag)),
  };
}
