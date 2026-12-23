// Geldtransit über eine gemeinsame Referenz (#1949): Bankumsatz und Umsatz im Konto des Zahlungsdienstleisters nennen dieselbe Kennung

import {
  aufKontoAngeboten,
  bankKennungen,
  gegenbuchungUeberReferenz,
  gemeinsameReferenz,
  mitReferenzabgleich,
  type OwnAccount,
  type ReferenzSeite,
} from "@haben/core";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { bankDuplicateProposalEligibleSql, bankNotPrivateMarkedSql, bankOpenAmountSql as openAmountSql } from "../../db/bank-open.ts";

type Umsatz = Omit<ReferenzSeite, "provider"> & { id: string; bankAccountId: string };

/** Umsätze dieser Konten, die ein Vorschlag sein dürfen, mit dem, was der Abgleich liest */
async function kandidaten(konten: readonly OwnAccount[], auswahl: SQL | undefined) {
  if (konten.length === 0) return [];
  return db
    .select({
      id: schema.bankTransactions.id,
      bankAccountId: schema.bankTransactions.bankAccountId,
      bookingDate: schema.bankTransactions.bookingDate,
      amount: schema.bankTransactions.amount,
      currency: schema.bankTransactions.currency,
      counterpartyName: schema.bankTransactions.counterpartyName,
      purpose: schema.bankTransactions.purpose,
      bankReference: schema.bankTransactions.bankReference,
      endToEndId: schema.bankTransactions.endToEndId,
      open: openAmountSql.mapWith(Number),
      provider: schema.bankAccounts.provider,
    })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankAccounts, eq(schema.bankAccounts.id, schema.bankTransactions.bankAccountId))
    .where(
      and(
        inArray(
          schema.bankTransactions.bankAccountId,
          konten.map((konto) => konto.id),
        ),
        auswahl,
        bankDuplicateProposalEligibleSql,
        bankNotPrivateMarkedSql,
      ),
    );
}

export type ReferenzTreffer = { gegenbuchung: Awaited<ReturnType<typeof kandidaten>>[number]; referenz: string; konto: OwnAccount };

const aufDerBank = (konten: readonly OwnAccount[]) => konten.filter((konto) => !konto.provider);
const beimDienstleister = (konten: readonly OwnAccount[]) => konten.filter((konto) => mitReferenzabgleich(konto.provider));

/**
 * Das Gegenstück zu jedem Umsatz, von der Bank und vom Konto des Dienstleisters aus, mit höchstens drei Abfragen für alle. Es
 * zählt nur, wenn es auf beiden Seiten eindeutig ist, auch gegenüber Umsätzen, die der Aufrufer nicht kennt (andere Konten,
 * Suche): Nennen zwei Bankumsätze dieselbe Kennung oder einer zwei Kennungen mit je einem Gegenstück, bekommt keiner eines.
 * Umsätze auf einem privaten Konto fehlen, dort bietet der Abgleich keinen Geldtransit an (#873); Gegenstück können sie sein.
 */
export async function referenzGegenbuchungen(umsaetze: readonly Umsatz[], konten: readonly OwnAccount[]): Promise<Map<string, ReferenzTreffer>> {
  const dienstleister = beimDienstleister(konten);
  if (dienstleister.length === 0) return new Map();
  const quellen = new Map([...aufDerBank(konten), ...dienstleister].filter((k) => aufKontoAngeboten("geldtransit", k.purpose)).map((k) => [k.id, k]));
  const offene = umsaetze.flatMap((umsatz) => {
    const konto = quellen.get(umsatz.bankAccountId);
    return konto && umsatz.open === umsatz.amount ? [{ ...umsatz, provider: konto.provider ?? null }] : [];
  });
  const genannt = (umsatz: Umsatz) => dienstleister.flatMap((konto) => bankKennungen(konto.provider, umsatz));
  const kennungen = new Set(offene.flatMap((umsatz) => (umsatz.provider ? (umsatz.endToEndId ?? []) : genannt(umsatz))));
  if (kennungen.size === 0) return new Map();
  const mitKennung = (gesucht: Iterable<string>) => kandidaten(dienstleister, inArray(schema.bankTransactions.endToEndId, [...gesucht]));
  const gesucht = await mitKennung(kennungen);
  if (gesucht.length === 0) return new Map();
  const gegenbetraege = [...new Set(gesucht.map((umsatz) => -umsatz.amount))];
  const bank = (await kandidaten(aufDerBank(konten), inArray(schema.bankTransactions.amount, gegenbetraege))).filter((umsatz) =>
    genannt(umsatz).some((kennung) => kennungen.has(kennung)),
  );
  // Nennt eine Bankzeile noch andere Kennungen, gehören auch deren Umsätze zum Vergleich
  const alle = new Set([...kennungen, ...bank.flatMap(genannt)]);
  const dort = alle.size > kennungen.size ? await mitKennung(alle) : gesucht;
  return new Map(
    offene.flatMap((umsatz) => {
      const [eigene, andere] = umsatz.provider ? [dort, bank] : [bank, dort];
      const treffer = gegenbuchungUeberReferenz(umsatz, andere);
      const konto = konten.find((k) => k.id === treffer?.gegenbuchung.bankAccountId);
      if (!treffer || !konto || gegenbuchungUeberReferenz(treffer.gegenbuchung, eigene)?.gegenbuchung.id !== umsatz.id) return [];
      return [[umsatz.id, { ...treffer, konto }] as const];
    }),
  );
}

/**
 * Umsätze mit dem Gegenbetrag (± 5 Tage), die nach ihrer Referenz zu einem anderen offenen Umsatz gehören als zu diesem. Der
 * Vorschlag über Betrag und Datum lässt sie aus: Sonst verlöre der andere sein Gegenstück, und Haben schlüge an ihm wieder den
 * Beleg vor. Eine andere Kennung allein genügt dafür nicht.
 */
export async function anderswoVergeben(umsatz: Umsatz & { bookingDate: string }, konto: OwnAccount, konten: readonly OwnAccount[]): Promise<Set<string>> {
  const seiten = [aufDerBank(konten), beimDienstleister(konten)] as const;
  const [eigene, andere] = konto.provider ? seiten.toReversed() : seiten;
  const nahe = sql`${schema.bankTransactions.bookingDate} between ${umsatz.bookingDate}::date - 5 and ${umsatz.bookingDate}::date + 5`;
  const gegenstuecke = await kandidaten(andere!, and(eq(schema.bankTransactions.amount, -umsatz.amount), nahe));
  if (gegenstuecke.length === 0) return new Set();
  const gleiche = await kandidaten(eigene!, eq(schema.bankTransactions.amount, umsatz.amount));
  const vergeben = gegenstuecke.filter((gegenstueck) => {
    const partner = gleiche.filter((anderer) => gemeinsameReferenz(anderer, gegenstueck));
    return partner.length > 0 && partner.every((anderer) => anderer.id !== umsatz.id);
  });
  return new Set(vergeben.map((gegenstueck) => gegenstueck.id));
}
