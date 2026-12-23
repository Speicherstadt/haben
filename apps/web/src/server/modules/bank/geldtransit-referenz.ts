// Geldtransit über eine gemeinsame Referenz (#1949): Bankumsatz und Umsatz im Konto des Zahlungsdienstleisters nennen dieselbe Kennung

import { aufKontoAngeboten, bankKennungen, gegenbuchungUeberReferenz, mitReferenzabgleich, type OwnAccount, type ReferenzSeite } from "@haben/core";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { bankDuplicateProposalEligibleSql, bankNotPrivateMarkedSql, bankOpenAmountSql as openAmountSql } from "../../db/bank-open.ts";

type Umsatz = Omit<ReferenzSeite, "provider"> & { id: string; bankAccountId: string };

/** Umsätze dieser Konten, die ein Vorschlag sein dürfen, mit dem, was der Abgleich liest */
async function kandidaten(konten: readonly OwnAccount[], auswahl: SQL) {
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

type Kandidat = Awaited<ReturnType<typeof kandidaten>>[number];
export type ReferenzTreffer = { gegenbuchung: Kandidat; referenz: string; konto: OwnAccount };

const mitKonto = (treffer: ReturnType<typeof gegenbuchungUeberReferenz<Kandidat>>, konten: readonly OwnAccount[]): ReferenzTreffer | null => {
  const konto = treffer && konten.find((k) => k.id === treffer.gegenbuchung.bankAccountId);
  return konto ? { ...treffer, konto } : null;
};

/**
 * Zu Umsätzen auf Bankkonten das Gegenstück beim Dienstleister, mit einer Abfrage für alle. Nennen zwei Umsätze dasselbe
 * Gegenstück, bekommt es keiner. Ein privates Konto fehlt: Dort bietet der Abgleich keinen Geldtransit an (#873).
 */
export async function referenzGegenbuchungen(
  umsaetze: readonly (Umsatz & { duplicatePending?: boolean })[],
  konten: readonly OwnAccount[],
): Promise<Map<string, ReferenzTreffer>> {
  const dienstleister = konten.filter((konto) => mitReferenzabgleich(konto.provider));
  if (dienstleister.length === 0) return new Map();
  const bankkonten = new Set(konten.filter((konto) => !konto.provider && aufKontoAngeboten("geldtransit", konto.purpose)).map((konto) => konto.id));
  const offene = umsaetze.filter((umsatz) => bankkonten.has(umsatz.bankAccountId) && umsatz.open === umsatz.amount && !umsatz.duplicatePending);
  const kennungen = new Set(offene.flatMap((umsatz) => dienstleister.flatMap((konto) => bankKennungen(konto.provider, umsatz))));
  if (kennungen.size === 0) return new Map();
  const vorrat = await kandidaten(dienstleister, inArray(schema.bankTransactions.endToEndId, [...kennungen]));
  const treffer = offene.flatMap((umsatz) => {
    const gefunden = mitKonto(gegenbuchungUeberReferenz({ ...umsatz, provider: null }, vorrat), konten);
    return gefunden ? [{ id: umsatz.id, gefunden }] : [];
  });
  const einmalig = treffer.filter((t) => treffer.every((u) => u === t || u.gefunden.gegenbuchung.id !== t.gefunden.gegenbuchung.id));
  return new Map(einmalig.map((t) => [t.id, t.gefunden]));
}

/** Das Gegenstück zu einem Umsatz, von der Bank aus oder vom Konto des Dienstleisters aus */
export async function referenzGegenbuchung(umsatz: Umsatz, konto: OwnAccount, konten: readonly OwnAccount[]): Promise<ReferenzTreffer | null> {
  if (!konto.provider) return (await referenzGegenbuchungen([umsatz], konten)).get(umsatz.id) ?? null;
  if (!mitReferenzabgleich(konto.provider)) return null;
  const vorrat = await kandidaten(
    konten.filter((k) => !k.provider),
    eq(schema.bankTransactions.amount, -umsatz.amount),
  );
  return mitKonto(gegenbuchungUeberReferenz({ ...umsatz, provider: konto.provider }, vorrat), konten);
}
