import { naechstesPersonenkonto, PERSONENKONTO_BEREICH, PERSONENKONTO_LABEL, personenkontoRolle, type PersonenkontoRolle } from "@haben/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { ContactError } from "./contacts.ts";
import { lockLedgerAccounts, reservedLedgerAccount, reservedOwner, reserveLedgerAccounts, SAMMELKREDITOR_SOURCE } from "./reserved-ledger-accounts.ts";

/*
 * Fehlende DATEV-Personenkonten vergeben (#327): automatisch, wenn ein Kontakt für den Export einen Debitor bzw. Kreditor
 * braucht und keinen hat. Die Sperre der Firmenzeile reiht gleichzeitige Vergaben hintereinander, wie bei den
 * Kundennummern (customer-numbers.ts); wer danach kommt, sieht die Nummer schon am Kontakt. Wiederverwendet wird keine
 * Nummer, die je an einem Kontakt stand (contact_versions) oder exportiert wurde (datev_personenkonten), keine
 * freigehaltene eines gelöschten Kontakts aus einem Umzug (reserved_ledger_accounts) und keine, auf die Buchungen gehen
 * (journal_lines, etwa aus einem Belegimport, #2777): Unter ihr führt die Kanzlei schon einen Partner. Den Sammelkreditor
 * des DATEV-Exports (#1439) überspringt die Vergabe nur; nach ihm zählt sie nicht weiter, er stand an keinem Kontakt.
 */

export const personenkontoKey = (contactId: string, rolle: PersonenkontoRolle) => `${contactId}:${rolle}`;

const COLUMN = { debitor: "debitor_nr", kreditor: "kreditor_nr" } as const;

async function vergebeneNummern(tx: Tx, rolle: PersonenkontoRolle): Promise<Set<number>> {
  const column = sql.raw(COLUMN[rolle]);
  const rows = await tx.execute<{ nr: number }>(sql`
    select ${column} as nr from contacts where ${column} is not null
    union select (data->>${COLUMN[rolle]})::int from contact_versions where data->>${COLUMN[rolle]} is not null
    union select nummer from datev_personenkonten where rolle = ${rolle}
    union select number from reserved_ledger_accounts where role = ${rolle} and source <> ${SAMMELKREDITOR_SOURCE}`);
  return new Set([...rows.map((r) => Number(r.nr)), ...(await journalNummern(tx, rolle))]);
}

/** Jetziger und frühere Sammelkreditoren (#1439): freigehalten, die Vergabe überspringt sie */
async function sammelkreditoren(tx: Tx, rolle: PersonenkontoRolle): Promise<number[]> {
  if (rolle !== "kreditor") return [];
  const rows = await tx
    .select({ number: schema.reservedLedgerAccounts.number })
    .from(schema.reservedLedgerAccounts)
    .where(and(eq(schema.reservedLedgerAccounts.role, "kreditor"), eq(schema.reservedLedgerAccounts.source, SAMMELKREDITOR_SOURCE)));
  return rows.map((r) => r.number);
}

/** Debitoren bzw. Kreditoren, auf die Buchungen gehen; Haben selbst bucht auf die Sammelkonten (personenkontoRolle) */
async function journalNummern(tx: Tx, rolle: PersonenkontoRolle): Promise<number[]> {
  const konten = await tx.selectDistinct({ account: schema.journalLines.account }).from(schema.journalLines);
  return konten.flatMap(({ account }) => (personenkontoRolle(account) === rolle ? [Number(account)] : []));
}

/** Kontakt außer `contactId`, der die Nummer trägt, früher trug oder mit ihr exportiert wurde; null = keiner */
export async function personenkontoKontakt(tx: Tx, rolle: PersonenkontoRolle, nr: number, contactId: string | null): Promise<string | null> {
  const column = sql.raw(COLUMN[rolle]);
  const [row] = await tx.execute<{ name: string }>(sql`
    select c.name from contacts c where c.id is distinct from ${contactId} and (c.${column} = ${nr}
      or exists (select 1 from contact_versions v where v.contact_id = c.id and (v.data->>${COLUMN[rolle]})::int = ${nr})
      or exists (select 1 from datev_personenkonten p where p.contact_id = c.id and p.rolle = ${rolle} and p.nummer = ${nr}))
    limit 1`);
  return row?.name ?? null;
}

/**
 * Wie `personenkontoKontakt`, dazu der gelöschte Kontakt, für den die Nummer freigehalten ist; null = frei. Dieselben
 * Quellen wie `vergebeneNummern` außer dem Journal, für eine einzelne Nummer, etwa aus einem Umzug: Wer eine Nummer
 * einträgt oder importiert, auf die Buchungen gehen, meint den Partner dieser Buchungen; seine Belege sollen dorthin.
 */
export async function personenkontoBelegtVon(tx: Tx, rolle: PersonenkontoRolle, nr: number, contactId: string | null): Promise<string | null> {
  const kontakt = await personenkontoKontakt(tx, rolle, nr, contactId);
  if (kontakt) return kontakt;
  const reserved = await reservedLedgerAccount(tx, rolle, nr);
  return reserved && reservedOwner(reserved);
}

/**
 * Warum eine Nummer nicht Sammelkreditor des DATEV-Exports (#1439) werden kann, als Satz; null = sie geht. Dieselben Quellen
 * wie die Vergabe (vergebeneNummern), denn ein Kontakt bekommt sie danach nie: Kontakte und ihre früheren Stände,
 * exportierte, freigehaltene und gebuchte Nummern. Ein früherer Sammelkreditor geht wieder, er stand an keinem Kontakt.
 * Der Aufrufer hält die Sperre der Firmenzeile (lockLedgerAccounts) bis zum Freihalten.
 */
export async function sammelkreditorVergeben(tx: Tx, nr: number): Promise<string | null> {
  const reserved = await reservedLedgerAccount(tx, "kreditor", nr);
  if (reserved?.source === SAMMELKREDITOR_SOURCE) return null;
  const kontakt = await personenkontoKontakt(tx, "kreditor", nr, null);
  if (kontakt) return `Kreditor ${nr} gehört in Haben schon zu „${kontakt}“.`;
  if (reserved) return `Kreditor ${nr} gehört in Haben schon zu ${reservedOwner(reserved)}.`;
  // Mehr Quellen hat vergebeneNummern nicht: Frühere Stände und exportierte Nummern hängen per Fremdschlüssel (ohne Cascade)
  // an einem bestehenden Kontakt, personenkontoKontakt findet sie also oben
  return (await journalNummern(tx, "kreditor")).includes(nr) ? `Auf Kreditor ${nr} gehen schon Buchungen im Journal, etwa aus einem Belegimport.` : null;
}

/** Hält die Nummer als Sammelkreditor frei; danach bekommt sie kein Kontakt, auch nach einer Änderung der Einstellung */
export async function sammelkreditorFreihalten(tx: Tx, nr: number): Promise<void> {
  await reserveLedgerAccounts(tx, [{ role: "kreditor", number: nr, source: SAMMELKREDITOR_SOURCE, partnerName: null }]);
}

/** Nummer je Kontakt und Rolle (Schlüssel personenkontoKey): die vorhandene, sonst eine neu vergebene */
export async function vergibPersonenkonten(actor: string, wanted: readonly { contactId: string; rolle: PersonenkontoRolle }[]): Promise<Map<string, number>> {
  return withActor(actor, async (tx) => {
    await lockLedgerAccounts(tx);
    const result = new Map<string, number>();
    for (const rolle of ["debitor", "kreditor"] as const) {
      const ids = [...new Set(wanted.filter((w) => w.rolle === rolle).map((w) => w.contactId))];
      if (ids.length === 0) continue;
      const column = rolle === "debitor" ? schema.contacts.debitorNr : schema.contacts.kreditorNr;
      const current = new Map(
        (await tx.select({ id: schema.contacts.id, nr: column }).from(schema.contacts).where(inArray(schema.contacts.id, ids))).map((c) => [c.id, c.nr]),
      );
      const vergeben = await vergebeneNummern(tx, rolle);
      const uebersprungen = await sammelkreditoren(tx, rolle);
      for (const id of ids.filter((i) => current.has(i))) {
        let nr = current.get(id) ?? null;
        if (nr === null) {
          nr = naechstesPersonenkonto(rolle, vergeben, uebersprungen);
          if (nr === null) {
            const { von, bis } = PERSONENKONTO_BEREICH[rolle];
            throw new ContactError(`Keine freie ${PERSONENKONTO_LABEL[rolle]}nummer mehr (${von} bis ${bis}).`);
          }
          vergeben.add(nr);
          await tx
            .update(schema.contacts)
            .set(rolle === "debitor" ? { debitorNr: nr } : { kreditorNr: nr })
            .where(eq(schema.contacts.id, id));
        }
        result.set(personenkontoKey(id, rolle), nr);
      }
    }
    return result;
  });
}
