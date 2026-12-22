import { fitTagName, tagName } from "@haben/core";
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { ensureTags, firstByKey, withKeys } from "./tags.ts";

/*
 * Tags aus einem anderen Programm an Kontakte (#2377). Ein Umzug läuft oft mehrmals; was jemand in Haben entfernt,
 * umbenannt, zusammengeführt oder gelöscht hat, darf dabei nicht zurückkommen. Das entscheidet das Änderungsprotokoll, nicht
 * ein eigener Merker: Es kennt jeden Namen, den ein Tag je trug, und jede Zuordnung, die es je gab.
 */

export interface ImportedTags {
  /** Neue Zuordnungen in diesem Lauf */
  assigned: number;
  /** Namen, die Haben so nicht führen kann und in diesem Lauf angeglichen zugeordnet hat */
  adjusted: { from: string; name: string }[];
  /** Namen, von denen angeglichen nichts übrig bleibt */
  unusable: string[];
  /** Namen, deren Tag in Haben gelöscht oder zusammengeführt ist und die deshalb an einem Kontakt fehlen */
  gone: string[];
  /** Namen, die an einem Kontakt fehlen, weil er schon einen anderen Tag hatte, der früher so hieß */
  skipped: string[];
}

/** Je Einfügen höchstens so viele Zuordnungen; Postgres erlaubt 65535 Parameter je Anweisung */
const CHUNK = 10_000;

const a = schema.auditLog;
const t = schema.tags;
const ct = schema.contactTags;

const pairKey = (contactId: string, tagId: string) => `${contactId}/${tagId}`;

/** Je Schlüssel die Tags, die so heißen oder je so hießen, der jüngste zuerst; `target` nimmt neue Zuordnungen auf */
async function tagsEverNamed(tx: Tx, keys: readonly string[]): Promise<Map<string, { ids: string[]; target: string | null }>> {
  const key = sql<string>`lower(${a.newValue} ->> 'name')`;
  const rows = await tx
    .select({ key, id: sql<string>`${a.rowId}`, current: sql<string | null>`max(lower(${t.name}))` })
    .from(a)
    .leftJoin(t, sql`${t.id}::text = ${a.rowId}`)
    .where(and(eq(a.tableName, "tags"), inArray(a.action, ["INSERT", "UPDATE"]), inArray(key, [...keys])))
    .groupBy(key, a.rowId)
    .orderBy(desc(max(a.seq)));
  const byKey = new Map<string, { ids: string[]; target: string | null }>();
  for (const name of keys) {
    const named = rows.filter((row) => row.key === name);
    if (named.length === 0) continue;
    const target = named.find((row) => row.current === name) ?? named.find((row) => row.current !== null);
    byKey.set(name, { ids: named.map((row) => row.id), target: target?.id ?? null });
  }
  return byKey;
}

/** Alle Paare aus Kontakt und Tag, die es je gab, auch gelöste und die gelöschter Tags */
async function pairsEver(tx: Tx, tagIds: readonly string[]): Promise<Set<string>> {
  const tagId = sql<string>`${a.newValue} ->> 'tag_id'`;
  const rows = await tx
    .selectDistinct({ contactId: sql<string>`${a.newValue} ->> 'contact_id'`, tagId })
    .from(a)
    .where(and(eq(a.tableName, "contact_tags"), eq(a.action, "INSERT"), inArray(tagId, [...tagIds])));
  return new Set(rows.map((row) => pairKey(row.contactId, row.tagId)));
}

/** Fehlende Tags anlegen, aber nur zu Namen, die Haben nie kannte; danach je Schlüssel die Tags */
async function prepareTags(tx: Tx, nameByKey: ReadonlyMap<string, string>) {
  const known = await tagsEverNamed(tx, [...nameByKey.keys()]);
  const unknown = [...nameByKey].filter(([key]) => !known.has(key)).map(([, name]) => name);
  if (unknown.length === 0) return known;
  await ensureTags(tx, unknown);
  return tagsEverNamed(tx, [...nameByKey.keys()]);
}

/**
 * Ordnet Kontakten die Tags aus einem Umzug zu. Nimmt nie einen Tag weg und überspringt jede Zuordnung, die es in Haben
 * schon einmal gab, auch unter einem früheren Namen des Tags: Wer sie gelöst hat, will sie nicht zurück. Eine neue
 * Zuordnung zu einem umbenannten Tag landet am umbenannten, zu einem gelöschten oder zusammengeführten bleibt sie weg und
 * steht in `gone`. Hatte der Kontakt nur einen früheren Tag dieses Namens, steht der Name in `skipped`. Ungültige Namen gleicht `fitTagName` an, statt den Umzug abzubrechen.
 */
export async function importContactTags(tx: Tx, wanted: ReadonlyMap<string, readonly string[]>): Promise<ImportedTags> {
  const fitted = new Map([...new Set([...wanted.values()].flat())].map((text) => [text, fitTagName(text)]));
  const names = [...new Set([...fitted.values()].filter((name) => name !== null))];
  const unusable = [...fitted].filter(([, name]) => name === null).map(([text]) => text);
  if (names.length === 0) return { assigned: 0, adjusted: [], unusable, gone: [], skipped: [] };

  const keys = await withKeys(tx, names);
  const keyByName = new Map(keys.map(({ name, key }) => [name, key]));
  const tagsByKey = await prepareTags(tx, firstByKey(keys));
  const had = await pairsEver(
    tx,
    [...tagsByKey.values()].flatMap((tag) => tag.ids),
  );

  const pairs = new Map<string, { contactId: string; tagId: string }>();
  const assignedNames = new Set<string>();
  const gone = new Set<string>();
  const skipped = new Set<string>();
  for (const [contactId, texts] of wanted) {
    for (const text of texts) {
      const tag = tagsByKey.get(keyByName.get(fitted.get(text) ?? "") ?? "");
      if (!tag) continue;
      if (tag.ids.some((id) => had.has(pairKey(contactId, id)))) {
        // Hieß ein anderer Tag früher so, ist offen, ob dieser hier gewollt ist: nicht zuordnen, aber nennen
        if (tag.target !== null && !had.has(pairKey(contactId, tag.target))) skipped.add(text);
        continue;
      }
      if (tag.target === null) {
        gone.add(text);
        continue;
      }
      pairs.set(pairKey(contactId, tag.target), { contactId, tagId: tag.target });
      assignedNames.add(text);
    }
  }
  const rows = [...pairs.values()];
  for (const start of Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) => i * CHUNK)) {
    await tx
      .insert(ct)
      .values(rows.slice(start, start + CHUNK))
      .onConflictDoNothing();
  }
  const adjusted = [...assignedNames].map((from) => ({ from, name: fitted.get(from)! })).filter(({ from, name }) => name !== tagName(from));
  return { assigned: rows.length, adjusted, unusable, gone: [...gone], skipped: [...skipped] };
}
