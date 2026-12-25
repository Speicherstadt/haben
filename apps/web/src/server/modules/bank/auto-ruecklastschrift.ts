// Eindeutig erkannte Rücklastschriften ohne Klick buchen (#3603), an Bankkonten mit eingeschalteter Zuordnung

import { carriesDirectDebitReference, type CollectedDirectDebit, directDebitReturnCandidates, findUnambiguousDirectDebitReturn } from "@haben/core";
import { and, asc, eq, isNull, lt, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { bankDuplicateProposalEligibleSql, bankOpenAmountSql } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { type AutoLauf, type Meldung, zeitraumGemeldet } from "./auto-meldungen.ts";
import { ausExternerQuelle, zugeordnet } from "./auto-umsaetze.ts";
import { AUTO_ZUORDNUNG_ACTOR } from "./auto-zuordnung-kennzeichen.ts";
import { allocateDirectDebitReturn, collectedDirectDebits } from "./lastschrift-abgleich.ts";

/**
 * Ganz offene, nie zugeordnete Abgänge in Euro, zu denen Haben einen Vorschlag machen darf, die ältesten zuerst, auf allen
 * Konten der Firma. Ohne Zahlungsdienstleister: Dort kommen keine Lastschriften aus Haben an, und Rückbuchungen ordnet eine
 * Person zu (#3714).
 */
async function offeneAbgaenge() {
  const t = schema.bankTransactions;
  const a = schema.bankAccounts;
  return db
    .select({
      id: t.id,
      bankAccountId: t.bankAccountId,
      bookingDate: t.bookingDate,
      amount: t.amount,
      counterpartyName: t.counterpartyName,
      purpose: t.purpose,
      bankReference: t.bankReference,
      endToEndId: t.endToEndId,
    })
    .from(t)
    .innerJoin(a, eq(a.id, t.bankAccountId))
    .where(
      and(
        isNull(a.excludedAt),
        ne(a.purpose, "zahlungsdienstleister"),
        lt(t.amount, 0),
        eq(t.currency, "EUR"),
        sql`${bankOpenAmountSql} = ${t.amount}`,
        bankDuplicateProposalEligibleSql,
        notExists(db.select({ id: schema.allocations.id }).from(schema.allocations).where(eq(schema.allocations.transactionId, t.id))),
      ),
    )
    .orderBy(asc(t.bookingDate), asc(t.id));
}

/** Nicht aufgehobene Bankzahlungen auf die Rechnung der Lastschrift über genau ihren Betrag, mit dem Umsatz dazu */
async function zahlungenMitBetrag(item: CollectedDirectDebit) {
  const z = schema.allocations;
  const gegenzeile = alias(z, "gegenzeile");
  const t = schema.bankTransactions;
  return db
    .select({ splitId: z.splitId, counterpartyIban: t.counterpartyIban, purpose: t.purpose, bankReference: t.bankReference, endToEndId: t.endToEndId })
    .from(z)
    .innerJoin(t, eq(t.id, z.transactionId))
    .where(
      and(
        eq(z.invoiceId, item.invoiceId),
        eq(z.amount, item.amount),
        isNull(z.reversesId),
        notExists(db.select({ id: gegenzeile.id }).from(gegenzeile).where(eq(gegenzeile.reversesId, z.id))),
      ),
    );
}

const iban = (wert: string | null) => (wert ?? "").replace(/\s/g, "").toUpperCase();

/**
 * Ob der Einzug selbst die Rechnung bezahlt hat. `gutgeschrieben` heißt nur, dass sie bezahlt ist: Hat der Kunde selbst
 * überwiesen und wartet die Sammelgutschrift noch auf ihre Zuordnung, stünde eine bezahlte Rechnung nach der Buchung offen.
 * Der Einzug ist eine Zahlung mit der Referenz der Lastschrift oder ein Teil einer aufgeteilten Gutschrift, die nicht vom
 * Konto des Kunden kommt (so bucht `allocateDirectDebitBatch`).
 */
async function durchEinzugBezahlt(item: CollectedDirectDebit): Promise<boolean> {
  const zahlungen = await zahlungenMitBetrag(item);
  return zahlungen.some(
    (zahlung) => carriesDirectDebitReference(zahlung, item) || (zahlung.splitId !== null && iban(zahlung.counterpartyIban) !== iban(item.debtorIban)),
  );
}

/**
 * Die Abgänge dieser Konten, die eindeutig eine Lastschrift zurückgeben. Kann ein zweiter offener Abgang dieselbe meinen,
 * auch ungenau oder auf einem anderen Konto, bleiben beide einer Person.
 */
async function eindeutigeRuecklastschriften(kontoIds: readonly string[]) {
  const items = await collectedDirectDebits();
  if (!items.some((item) => item.state === "gutgeschrieben")) return [];
  const abgaenge = (await offeneAbgaenge()).map((umsatz) => ({ umsatz, kandidaten: directDebitReturnCandidates(umsatz, items) }));
  const treffer = abgaenge.flatMap(({ umsatz, kandidaten }) => {
    const item = kandidaten.length > 0 && kontoIds.includes(umsatz.bankAccountId) ? findUnambiguousDirectDebitReturn(umsatz, items)?.item : undefined;
    return item && abgaenge.filter((abgang) => abgang.kandidaten.includes(item)).length === 1 ? [{ umsatz, item }] : [];
  });
  if (treffer.length === 0) return [];
  const extern = await ausExternerQuelle(treffer.map(({ umsatz }) => umsatz.id));
  const bezahlt = await Promise.all(treffer.map(({ item }) => durchEinzugBezahlt(item)));
  return treffer.filter(({ umsatz }, i) => bezahlt[i] && !extern.has(umsatz.id)).map(({ umsatz }) => umsatz);
}

/**
 * Bucht jede eindeutige Rücklastschrift wie „Rechnung wieder öffnen“ (`allocateDirectDebitReturn`), jede in ihrer eigenen
 * Transaktion. In einen gemeldeten Zeitraum bucht die Automatik wie bei den Zahlungseingängen nicht (auto-zuordnung.ts).
 */
export async function ruecklastschriftenBuchen(kontoIds: readonly string[]): Promise<AutoLauf> {
  if (kontoIds.length === 0) return { gebucht: 0, meldungen: [] };
  const gebucht: string[] = [];
  const meldungen: Meldung[] = [];
  for (const umsatz of await eindeutigeRuecklastschriften(kontoIds)) {
    if (await periodReported(db, umsatz.bookingDate)) {
      meldungen.push(zeitraumGemeldet(umsatz));
      continue;
    }
    try {
      await allocateDirectDebitReturn(AUTO_ZUORDNUNG_ACTOR, umsatz.id);
      gebucht.push(umsatz.id);
    } catch (error) {
      // Hat ein anderer Lauf oder eine Person den Umsatz inzwischen zugeordnet, ist nichts schiefgegangen
      if (await zugeordnet(umsatz.id)) continue;
      meldungen.push({
        umsatzId: umsatz.id,
        text: `Automatische Zuordnung (Rücklastschrift): ${error instanceof Error ? error.message : "Unbekannter Fehler"}`,
      });
    }
  }
  return { gebucht: gebucht.length, meldungen };
}
