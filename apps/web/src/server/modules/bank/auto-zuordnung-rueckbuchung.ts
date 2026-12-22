// Zahlungseingänge, die dasselbe Konto schon wieder zurückgebucht hat: Die Automatik (auto-zuordnung.ts) lässt sie liegen

import { holtZahlungZurueck, type MatchTransaction, type OpenItem } from "@haben/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/** Ein Zahlungseingang mit der Rechnung, die er bezahlen würde */
export interface EingangZurRechnung {
  eingang: MatchTransaction & { id: string; bankAccountId: string };
  item: OpenItem;
}

/** Abgänge der Konten über genau einen dieser Beträge, mit der Zahlung, auf die sich die Lieferung des Abrufs bezieht */
async function abgaengeUeber(paare: readonly EingangZurRechnung[]) {
  const t = schema.bankTransactions;
  const m = schema.importMovements;
  return db
    .select({
      bankAccountId: t.bankAccountId,
      bookingDate: t.bookingDate,
      amount: t.amount,
      counterpartyName: t.counterpartyName,
      counterpartyIban: t.counterpartyIban,
      purpose: t.purpose,
      bankReference: t.bankReference,
      endToEndId: t.endToEndId,
      bezug: sql<string | null>`${m.refs} ->> 'relatedEventId'`,
    })
    .from(t)
    .leftJoin(m, eq(m.transactionId, t.id))
    .where(
      and(
        inArray(t.bankAccountId, [...new Set(paare.map(({ eingang }) => eingang.bankAccountId))]),
        sql`${t.amount} = any(${sql.param([...new Set(paare.map(({ eingang }) => -eingang.amount))])}::bigint[])`,
      ),
    );
}

/**
 * Welche dieser Eingänge ihr Konto schon wieder zurückgebucht hat, etwa als Rücklastschrift im selben Auszug oder als
 * Rückbuchung vor dem Festschreiben der Rechnung. Der Abgang nennt die Zahlung mit ihrer Kennung (PayPal, Stripe) oder
 * passt nach `holtZahlungZurueck`. Ob er selbst schon zugeordnet ist, spielt keine Rolle: Das Geld ist weg.
 */
export async function zurueckgeholt(paare: readonly EingangZurRechnung[]): Promise<Set<string>> {
  if (paare.length === 0) return new Set();
  const m = schema.importMovements;
  const [abgaenge, lieferungen] = await Promise.all([
    abgaengeUeber(paare),
    db
      .select({ id: m.transactionId, ereignis: m.sourceEventId })
      .from(m)
      .where(sql`${m.transactionId} = any(${sql.param(paare.map(({ eingang }) => eingang.id))}::uuid[])`),
  ]);
  const ereignis = new Map(lieferungen.map((zeile) => [zeile.id, zeile.ereignis]));
  return new Set(
    paare
      .filter(({ eingang, item }) =>
        abgaenge.some(
          (abgang) =>
            abgang.bankAccountId === eingang.bankAccountId &&
            ((abgang.bezug !== null && abgang.amount === -eingang.amount && abgang.bezug === ereignis.get(eingang.id)) ||
              holtZahlungZurueck(abgang, eingang, item)),
        ),
      )
      .map(({ eingang }) => eingang.id),
  );
}
