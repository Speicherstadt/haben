import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "../../db/index.ts";

/*
 * Übernommene Buchung (Herkunft „Import“, eine Zeile in external_imports) und ihr Beleg im Archiv. Gelesen statt gespeichert,
 * damit die Reihenfolge von Archivieren und Buchen egal ist und der Payload-Hash früherer Importe gilt.
 */

const x = schema.externalImports;
const v = schema.lexofficeVouchers;

const paket = { buchung: alias(x, "import_buchung"), beleg: alias(x, "import_beleg") };
/** JSON-Eingang (#2651): `beleg` nennt den `invoice`-Eintrag derselben Quelle, und der trägt den Archivbeleg */
const ausPaket = (bedingung: SQL) =>
  db
    .select({ id: paket.buchung.id, voucherId: paket.beleg.voucherId })
    .from(paket.buchung)
    .innerJoin(
      paket.beleg,
      and(
        eq(paket.buchung.kind, "journal"),
        eq(paket.beleg.source, paket.buchung.source),
        eq(paket.beleg.kind, "invoice"),
        eq(paket.beleg.externalId, sql`${paket.buchung.payload}->>'beleg'`),
      ),
    )
    .where(bedingung);

const bb = { buchung: alias(x, "bb_buchung"), beleg: alias(v, "bb_beleg") };
/**
 * Stapel von BuchhaltungsButler und Beleg aus demselben Export: Das Archiv führt ihn als `booking/<Jahr>/<Buchungsnummer>`
 * (parse.ts in @haben/import), die Buchung als `<Jahr>/<Buchungsnummer>`.
 */
const ausBuchhaltungsButler = (bedingung: SQL) =>
  db
    .select({ id: bb.buchung.id, voucherId: bb.beleg.id })
    .from(bb.buchung)
    .innerJoin(
      bb.beleg,
      and(
        eq(bb.buchung.kind, "journal"),
        sql`${bb.buchung.payload}->'evidence'->'beleginfo'->>'Buchungsnummer' <> ''`,
        eq(bb.beleg.source, "buchhaltungsbutler"),
        eq(bb.beleg.lexofficeId, sql`'booking/' || ${bb.buchung.externalId}`),
        // Bei abweichendem Wirtschaftsjahr tragen zwei Zeiträume dasselbe Jahr in der Kennung; Tag und Monat unterscheiden sie
        sql`lpad(btrim(${bb.beleg.raw}->'datev'->>'Belegdatum'), 4, '0') = substr(${bb.buchung.payload}->>'date', 9, 2) || substr(${bb.buchung.payload}->>'date', 6, 2)`,
      ),
    )
    .where(bedingung);

const datev = sql`${x.payload}->'evidence'->'datev'`;
const guid = sql<string | null>`lower(substring(${datev}->>'beleglink' from '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'))`;
/** Wie datevNormalisierteNummer im Archiv und der Index lexoffice_vouchers_number_normalized */
const normalisiert = (nummer: SQL) => sql`regexp_replace(lower(regexp_replace(${nummer}, '\\s+', '', 'g')), '^0+(?=.)', '')`;
const mitGuid = sql`${v.source} in ('accountable', 'sevdesk-export')`;
const nachGuid = sql`(${guid} is not null and ${mitGuid} and lower(${v.raw}->>'guid') = ${guid})`;
const nachNummer = sql`(${guid} is null and ${datev}->>'belegfeld1' ~ '[0-9]' and ${v.number} <> '' and ${normalisiert(sql`${v.number}`)} = ${normalisiert(sql`${datev}->>'belegfeld1'`)})`;
const ausArchivstapel = sql`${x.kind} = 'journal' and ${x.payload}->'evidence' ? 'archiv'`;

/**
 * Stapel aus dem Archiv (datev-journal-archiv.ts): Beleg mit der GUID aus dem Beleglink, sonst mit der Nummer aus Belegfeld 1.
 * Eine Nummer vergeben auch andere Anbieter, deshalb muss sie einmalig sein und dazu Betrag oder Datum stimmen; sonst kein Link.
 */
async function ausStapel(ids: string[]) {
  // Erst die Belege je Schlüssel zusammenfassen, dann verbinden: Buchungen mal Belege wären bei großen Beständen Minuten.
  // `materialized`, weil Postgres die Zusammenfassung ohne frische Statistik sonst je Buchung wiederholt
  const belege = (schluessel: SQL, gesucht: SQL, nur: SQL) => sql`
    select ${schluessel} as schluessel, (array_agg(${v.id}))[1] as id, min(abs(${v.gross}))::text as betrag, min(${v.date})::text as datum
    from ${v} where ${nur} and ${schluessel} in (select ${gesucht} from buchung) group by 1 having count(*) = 1`;
  return db.execute<{ id: string; voucherId: string }>(sql`
    with buchung as materialized (
      select ${x.id} as id, ${guid} as guid, ${x.payload}->'evidence'->'archiv'->>'betrag' as betrag, ${x.payload}->>'date' as datum,
        case when ${guid} is null and ${datev}->>'belegfeld1' ~ '[0-9]' then ${normalisiert(sql`${datev}->>'belegfeld1'`)} end as nummer
      from ${x} where ${and(inArray(x.id, ids), ausArchivstapel)}
    ),
    je_guid as materialized (${belege(sql`lower(${v.raw}->>'guid')`, sql`guid`, mitGuid)}),
    je_nummer as materialized (${belege(normalisiert(sql`${v.number}`), sql`nummer`, sql`${v.number} <> ''`)})
    select b.id, v.id as "voucherId" from buchung b join je_guid v on v.schluessel = b.guid
    union all
    select b.id, v.id from buchung b join je_nummer v on v.schluessel = b.nummer and (v.betrag = b.betrag or v.datum = b.datum)`);
}

/** Archivbeleg je Zeile in external_imports; ein ausdrücklicher Verweis geht vor */
export async function importArchivbelege(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const [stapel, butler, eingang] = await Promise.all([
    ausStapel(ids),
    ausBuchhaltungsButler(inArray(bb.buchung.id, ids)),
    ausPaket(inArray(paket.buchung.id, ids)),
  ]);
  return new Map([...stapel, ...butler, ...eingang].flatMap((r) => (r.voucherId ? [[r.id, r.voucherId] as const] : [])));
}

/** Zeilen in external_imports, deren Buchung auf diesen Archivbeleg verweist */
export async function importeZumArchivbeleg(id: string): Promise<string[]> {
  const [eingang, butler, kandidaten] = await Promise.all([
    ausPaket(eq(paket.beleg.voucherId, id)),
    ausBuchhaltungsButler(eq(bb.beleg.id, id)),
    db
      .select({ id: x.id })
      .from(x)
      .innerJoin(v, sql`(${nachGuid} or ${nachNummer})`)
      .where(and(eq(v.id, id), ausArchivstapel)),
  ]);
  const stapel = kandidaten.length > 0 ? await ausStapel(kandidaten.map((k) => k.id)) : [];
  return [...eingang, ...butler, ...stapel.filter((r) => r.voucherId === id)].map((r) => r.id);
}
