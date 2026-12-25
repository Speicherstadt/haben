// Eindeutig erkannte Rücklastschriften ohne Klick buchen (#3603), an Bankkonten mit eingeschalteter Zuordnung

import { type CollectedDirectDebit, findUnambiguousDirectDebitReturn, vortag } from "@haben/core";
import { and, asc, eq, lt, ne, notExists, sql } from "drizzle-orm";
import { bankDuplicateProposalEligibleSql, bankNotPrivateMarkedSql, bankOpenAmountSql } from "../../db/bank-open.ts";
import { db, schema } from "../../db/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { rechnungZahlungen } from "../rechnungen/index.ts";
import { type AutoLauf, type Meldung, zeitraumGemeldet } from "./auto-meldungen.ts";
import { ausExternerQuelle, unter, zugeordnet } from "./auto-umsaetze.ts";
import { AUTO_ZUORDNUNG_ACTOR } from "./auto-zuordnung-kennzeichen.ts";
import { allocateDirectDebitReturn, collectedDirectDebits } from "./lastschrift-abgleich.ts";

/**
 * Ganz offene, nie zugeordnete Abgänge in Euro, zu denen Haben einen Vorschlag machen darf, die ältesten zuerst. Ohne
 * Zahlungsdienstleister: Dort kommen keine Lastschriften aus Haben an, und Rückbuchungen ordnet eine Person zu (#3714).
 */
async function offeneAbgaenge(kontoIds: readonly string[]) {
  const t = schema.bankTransactions;
  const a = schema.bankAccounts;
  return db
    .select({
      id: t.id,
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
        unter(t.bankAccountId, kontoIds),
        ne(a.purpose, "zahlungsdienstleister"),
        lt(t.amount, 0),
        eq(t.currency, "EUR"),
        sql`${bankOpenAmountSql} = ${t.amount}`,
        // Nur was wie eine Rückgabe aussieht oder eine Referenz aus Haben trägt; genau prüft findUnambiguousDirectDebitReturn
        sql`regexp_replace(concat(${t.endToEndId}, ${t.bankReference}, ${t.purpose}), '\\s', '', 'g') ~* 'haben-|r(ü|ue)ck(lastschrift|belastung|gabe)|return|reject|refund'`,
        bankDuplicateProposalEligibleSql,
        bankNotPrivateMarkedSql,
        notExists(db.select({ id: schema.allocations.id }).from(schema.allocations).where(eq(schema.allocations.transactionId, t.id))),
      ),
    )
    .orderBy(asc(t.bookingDate), asc(t.id));
}

/**
 * Ob die Lastschrift selbst die Rechnung bezahlt hat: Ihr Betrag ist zwischen dem Einzug (die Bank bucht bis zu einen Tag
 * davor) und der Rückgabe als Bankzahlung gebucht. `gutgeschrieben` heißt nur, dass die Rechnung bezahlt ist: Hat der Kunde
 * nach der Rückgabe überwiesen und wartet die Sammelgutschrift noch auf ihre Zuordnung, bliebe die Rechnung sonst
 * fälschlich offen.
 */
async function durchEinzugBezahlt(item: CollectedDirectDebit, rueckgabe: string): Promise<boolean> {
  const zahlungen = await rechnungZahlungen(item.invoiceId);
  const aufgehoben = new Set(zahlungen.map((z) => z.reverses));
  return zahlungen.some(
    (z) =>
      z.kind === "bank" && z.amount === item.amount && !z.reverses && !aufgehoben.has(z.id) && z.date >= vortag(item.collectionDate) && z.date <= rueckgabe,
  );
}

/** Die Abgänge, die eindeutig eine Lastschrift zurückgeben; zwei zur selben Lastschrift bleiben beide einer Person */
async function eindeutigeRuecklastschriften(kontoIds: readonly string[]) {
  const items = await collectedDirectDebits();
  if (!items.some((item) => item.state === "gutgeschrieben")) return [];
  const treffer = (await offeneAbgaenge(kontoIds)).flatMap((umsatz) => {
    const found = findUnambiguousDirectDebitReturn(umsatz, items);
    return found ? [{ umsatz, item: found.item }] : [];
  });
  if (treffer.length === 0) return [];
  const extern = await ausExternerQuelle(treffer.map(({ umsatz }) => umsatz.id));
  const einzeln = treffer.filter(({ umsatz, item }) => !extern.has(umsatz.id) && treffer.filter((t) => t.item === item).length === 1);
  const bezahlt = await Promise.all(einzeln.map(({ umsatz, item }) => durchEinzugBezahlt(item, umsatz.bookingDate)));
  return einzeln.filter((_, i) => bezahlt[i]).map(({ umsatz }) => umsatz);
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
