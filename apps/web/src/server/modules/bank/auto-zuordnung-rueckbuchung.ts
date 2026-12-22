// Welche Zahlungen zu einer Rechnung zählen, bevor die Automatik (auto-zuordnung.ts) eine davon bucht: auch die auf
// anderen Konten, aber keine, die ihr Konto schon wieder zurückgebucht hat

import { type Abgang, kannZurueckholen, type MatchTransaction, nenntRechnungImVorschlag, type OpenItem, zurueckgeholteZahlungen } from "@haben/core";
import { and, eq, gte, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import {
  bankAccountIncludedSql,
  bankDuplicateConfirmedSql,
  bankDuplicateProposalEligibleSql,
  bankNeutralizedSql,
  bankNotPrivateMarkedSql,
  bankOpenAmountSql,
} from "../../db/bank-open.ts";

/** Ein offener Zahlungseingang mit der Rechnung, die er nennt */
export interface ZahlungZurRechnung {
  eingang: MatchTransaction & { id: string; bankAccountId: string };
  item: OpenItem;
}

const t = schema.bankTransactions;

const UMSATZ = {
  id: t.id,
  bankAccountId: t.bankAccountId,
  bookingDate: t.bookingDate,
  amount: t.amount,
  counterpartyName: t.counterpartyName,
  counterpartyIban: t.counterpartyIban,
  purpose: t.purpose,
  bankReference: t.bankReference,
  endToEndId: t.endToEndId,
};

/**
 * Alle ganz offenen Zahlungen zu den Rechnungen der `kandidaten`, mit genau deren Betrag und auf jedem Konto der Firma:
 * auch die, die nur eine Person zuordnen darf, etwa weil das Konto die Automatik nicht hat oder die Zahlung nur die
 * Bestellnummer nennt. Sonst bezahlte eine spätere, doppelte Zahlung die Rechnung. Ohne Umsätze, für die Haben nichts
 * vorschlägt (Dubletten, privat).
 */
export async function zahlungenZu(kandidaten: readonly ZahlungZurRechnung[]): Promise<ZahlungZurRechnung[]> {
  if (kandidaten.length === 0) return [];
  // Je Betrag gibt es höchstens eine Rechnung: Hätten zwei offene denselben, wäre keine Zahlung eindeutig
  const jeBetrag = new Map(kandidaten.map(({ item }) => [item.open, item]));
  const eingaenge = await db
    .select(UMSATZ)
    .from(t)
    .where(
      and(
        sql`${t.amount} = any(${sql.param([...jeBetrag.keys()])}::bigint[])`,
        bankAccountIncludedSql("bank_transactions.bank_account_id"),
        sql`${bankOpenAmountSql} = ${t.amount}`,
        bankDuplicateProposalEligibleSql,
        bankNotPrivateMarkedSql,
      ),
    );
  return eingaenge.flatMap((eingang) => {
    const item = jeBetrag.get(eingang.amount);
    return item && nenntRechnungImVorschlag(eingang, item) ? [{ eingang, item }] : [];
  });
}

/** Abgänge, die eine der Zahlungen zurückholen können, mit der Zahlung, auf die sich die Lieferung des Abrufs bezieht */
async function abgaengeZu(zahlungen: readonly ZahlungZurRechnung[]): Promise<(Abgang & { bankAccountId: string; bezug: string | null })[]> {
  const m = schema.importMovements;
  const a = schema.bankAccounts;
  const eingaenge = zahlungen.map(({ eingang }) => eingang);
  const tage = eingaenge.map((eingang) => eingang.bookingDate).toSorted();
  const kleinster = Math.min(...eingaenge.map((eingang) => eingang.amount));
  return db
    .select({
      ...UMSATZ,
      offen: sql<boolean>`${bankOpenAmountSql} = ${t.amount}`,
      anbieter: a.provider,
      bezug: sql<string | null>`${m.refs} ->> 'relatedEventId'`,
    })
    .from(t)
    .innerJoin(a, eq(a.id, t.bankAccountId))
    .leftJoin(m, eq(m.transactionId, t.id))
    .where(
      and(
        sql`${t.bankAccountId} = any(${sql.param([...new Set(eingaenge.map((eingang) => eingang.bankAccountId))])}::uuid[])`,
        gte(t.bookingDate, tage[0]!),
        // Höher als die Zahlung nur bei einer Rückgabe; der Text entscheidet genau in istRueckgabe (lastschrift-abgleich.ts)
        or(
          sql`${t.amount} = any(${sql.param([...new Set(eingaenge.map((eingang) => -eingang.amount))])}::bigint[])`,
          and(lt(t.amount, -kleinster), sql`concat_ws(' ', ${t.purpose}, ${t.bankReference}) ~* 'r(ü|ue)ck|return|reject|refund'`),
        ),
        // Mit einem anderen Umsatz verrechnet oder doppelt geliefert: Dieses Geld ging nicht für die Zahlung ab
        sql`not ${bankNeutralizedSql}`,
        sql`not ${bankDuplicateConfirmedSql}`,
      ),
    );
}

/** Nummern der festgeschriebenen Rechnungen, je Rechnung mit der, die sie korrigiert oder storniert */
const rechnungsnummern = () =>
  db
    .select({ id: schema.invoices.id, correctsId: schema.invoices.correctsId, number: schema.invoices.number })
    .from(schema.invoices)
    .where(eq(schema.invoices.status, "final"));

/**
 * Die Zahlungen ohne die, die ihr Konto schon wieder zurückgebucht hat, etwa als Rücklastschrift im selben Auszug oder
 * als Rückbuchung vor dem Festschreiben der Rechnung. Der Abgang nennt die Zahlung mit ihrer Kennung (PayPal, Stripe)
 * oder passt nach `kannZurueckholen`; je Abgang ist eine Zahlung weg (`zurueckgeholteZahlungen`).
 */
export async function ohneZurueckgeholte(zahlungen: readonly ZahlungZurRechnung[]): Promise<ZahlungZurRechnung[]> {
  if (zahlungen.length === 0) return [];
  const m = schema.importMovements;
  const [abgaenge, lieferungen, rechnungen] = await Promise.all([
    abgaengeZu(zahlungen),
    db
      .select({ id: m.transactionId, ereignis: m.sourceEventId })
      .from(m)
      .where(sql`${m.transactionId} = any(${sql.param(zahlungen.map(({ eingang }) => eingang.id))}::uuid[])`),
    rechnungsnummern(),
  ]);
  const ereignis = new Map(lieferungen.map((zeile) => [zeile.id, zeile.ereignis]));
  const gruppen = new Map<string, ZahlungZurRechnung[]>();
  for (const zahlung of zahlungen) {
    const schluessel = `${zahlung.eingang.bankAccountId} ${zahlung.item.id}`;
    gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), zahlung]);
  }
  const zurueck = [...gruppen.values()].flatMap((gruppe) => {
    const { eingang, item } = gruppe[0]!;
    const andere = rechnungen.flatMap(({ id, correctsId, number }) => (number && id !== item.id && correctsId !== item.id ? [number] : []));
    const weg = zurueckgeholteZahlungen(
      gruppe.map((zahlung) => zahlung.eingang),
      abgaenge.filter((abgang) => abgang.bankAccountId === eingang.bankAccountId),
      (abgang, zahlung) => {
        const genannt = abgang.bezug === null ? undefined : gruppe.find((z) => ereignis.get(z.eingang.id) === abgang.bezug)?.eingang;
        if (genannt) return genannt.id === zahlung.id && abgang.amount <= -zahlung.amount;
        // Nennt der Abgang eine Zahlung, die nicht zu dieser Rechnung gehört, sagt der gleiche Zahler nichts mehr
        const zuAnderer = abgang.bezug !== null && ereignis.has(zahlung.id);
        return kannZurueckholen({ ...abgang, offen: abgang.offen && !zuAnderer }, zahlung, item, andere);
      },
    );
    return [...weg].map((zahlung) => zahlung.id);
  });
  const weg = new Set(zurueck);
  return zahlungen.filter(({ eingang }) => !weg.has(eingang.id));
}
