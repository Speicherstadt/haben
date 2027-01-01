import { abweichenderEmpfaenger, compactIban, germanDay, type MatchTransaction, suggestMatches, vomKundenGezahlt } from "@haben/core";
import { lueckenlosBis, nenntBeginn } from "@haben/import";
import { and, eq, gt, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { bankAccountIncludedSql, bankOpenAmountSql, echterImport } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { eingangZurRechnungOffen } from "./eingang-zur-rechnung.ts";
import { abgedecktBis, lieferungen, ungefiltert, vollstaendigBis } from "./import-abdeckung.ts";
import { openItems } from "./offene-posten.ts";
import { nichtPrivat } from "./privat-kennzeichnung.ts";
import { FORMAT_VON_HAND } from "./von-hand.ts";

/*
 * Was der Bankabgleich vor einer vorbereiteten Zahlungserinnerung sagt (#4064): wie aktuell das Konto ist und ob dort ein Eingang
 * wartet. Ein Treffer zu viel kostet nur eine Erinnerung, die später geht; einer zu wenig mahnt jemanden, der schon gezahlt hat.
 */

/**
 * Bis zu welchem Tag Haben alle Umsätze eines Kontos kennt, angefangen beim Tag der Rechnung: Fehlt dazwischen ein Auszug, kann
 * die Zahlung darin stehen. Von Hand eingetragene Umsätze zählen nicht, sie sagen nichts über die übrigen. null für ein Konto
 * ohne Import, ein ausgeschlossenes und ein unbekanntes.
 */
async function umsaetzeBis(ibans: readonly string[]): Promise<(iban: string, seit: string) => string | null> {
  const { bankAccounts: a, bankImports: i } = schema;
  const rows = await db
    .select({
      iban: a.iban,
      format: i.format,
      von: i.periodFrom,
      bis: abgedecktBis,
      anfang: i.openingBalance,
      ende: i.closingBalance,
    })
    .from(a)
    .innerJoin(i, eq(i.bankAccountId, a.id))
    .leftJoin(lieferungen, eq(lieferungen.importId, i.id))
    .where(
      and(
        inArray(a.iban, [...new Set(ibans.map(compactIban))]),
        isNull(a.excludedAt),
        echterImport,
        ungefiltert,
        ne(i.format, FORMAT_VON_HAND),
        isNotNull(vollstaendigBis),
      ),
    );
  return (iban, seit) =>
    lueckenlosBis(
      rows.flatMap(({ iban: konto, format, ...zeitraum }) => (konto === compactIban(iban) ? [{ ...zeitraum, vonGenannt: nenntBeginn(format) }] : [])),
      seit,
    );
}

/** Eingänge mit offenem Teil auf Konten im Abgleich, nicht als privat gekennzeichnet; auch mit Dublettenverdacht */
async function offeneEingaenge(): Promise<MatchTransaction[]> {
  const t = schema.bankTransactions;
  return db
    .select({
      bookingDate: t.bookingDate,
      amount: bankOpenAmountSql.mapWith(Number),
      counterpartyName: t.counterpartyName,
      counterpartyIban: t.counterpartyIban,
      purpose: t.purpose,
      bankReference: t.bankReference,
      endToEndId: t.endToEndId,
    })
    .from(t)
    .where(and(sql`${bankOpenAmountSql} > 0`, nichtPrivat(), bankAccountIncludedSql("bank_transactions.bank_account_id")));
}

/** Vorgemerkte Eingänge (vormerkungen.ts): noch nicht gebucht, aber unterwegs */
async function vorgemerkteEingaenge(): Promise<MatchTransaction[]> {
  const v = schema.bankPendingTransactions;
  const rows = await db
    .select()
    .from(v)
    .where(and(gt(v.amount, 0), bankAccountIncludedSql("bank_pending_transactions.bank_account_id")));
  return rows.map((row) => ({ ...row, bookingDate: row.bookingDate ?? germanDay(row.createdAt) }));
}

/** Der heutige Name des Kunden je Rechnung: Nach einer Umbenennung zahlt er unter dem neuen, auf der Rechnung steht der alte */
async function heutigeNamen(ids: readonly string[]): Promise<Map<string, string>> {
  const { contacts: c, invoices: i } = schema;
  const rows = await db
    .select({ id: i.id, name: c.name })
    .from(i)
    .innerJoin(c, eq(c.id, i.contactId))
    .where(inArray(i.id, [...ids]));
  return new Map(rows.map(({ id, name }) => [id, name]));
}

type Rechnung = { id: string; empfaengerName?: string | null } & Parameters<typeof eingangZurRechnungOffen>[0];

/**
 * Rechnungen, zu denen ein nicht zugeordneter Eingang passen kann: wie vor einer Mahnung über die REST-API
 * (eingang-zur-rechnung.ts), dazu alles, was der Bankabgleich zu ihnen vorschlüge, etwa eine Zahlung mit Skonto, und jeder Eingang
 * vom Kunden selbst, auch ohne Nummer und über einen anderen Betrag.
 */
async function wartendeEingaenge(rechnungen: readonly Rechnung[]): Promise<ReadonlySet<string>> {
  const treffer = new Set<string>();
  if (rechnungen.length === 0) return treffer;
  for (const rechnung of rechnungen) if (await eingangZurRechnungOffen(rechnung)) treffer.add(rechnung.id);
  const eingaenge = [...(await offeneEingaenge()), ...(await vorgemerkteEingaenge())];
  if (eingaenge.length === 0) return treffer;
  const namen = new Map(rechnungen.map((r) => [r.id, r.empfaengerName]));
  const heute = await heutigeNamen([...namen.keys()]);
  const posten = (await openItems())
    .filter((item) => item.type === "invoice" && namen.has(item.id))
    .map((item) => {
      // Bei früheren Übernahmen steht der Empfänger nur in der E-Rechnung, ausgelesen für die Erinnerung (#4485).
      const empfaenger = item.empfaenger ?? abweichenderEmpfaenger(item.partyName, namen.get(item.id));
      return empfaenger ? { ...item, empfaenger } : item;
    });
  for (const eingang of eingaenge) {
    for (const { item } of suggestMatches(eingang, posten, posten.length)) treffer.add(item.id);
    for (const item of posten)
      if ([item.partyName, heute.get(item.id) ?? ""].some((partyName) => vomKundenGezahlt(eingang, { ...item, partyName }))) treffer.add(item.id);
  }
  return treffer;
}

export const mahnBankstand = { umsaetzeBis, wartendeEingaenge };
