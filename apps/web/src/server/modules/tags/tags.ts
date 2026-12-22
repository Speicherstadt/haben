import { sortTags, tagName, tagNameProblem, type TagRef } from "@haben/core";
import { eq, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { isUniqueViolation, UserError } from "../../errors.ts";

/*
 * Tags (#2377): anlegen, umbenennen, zusammenführen und löschen. Was ein Tag trägt, steht je Objektart in einer
 * Zuordnungstabelle (`ASSIGNMENTS`); eine neue Objektart (Belege, Rechnungen, Angebote) kommt dort dazu und wird dann
 * mitgezählt, zusammengeführt und beim Löschen gelöst.
 */

export class TagError extends UserError {}

/** Ein Tag mit der Zahl seiner Zuordnungen über alle Objektarten */
export interface Tag extends TagRef {
  uses: number;
}

/** Zuordnungstabellen: Name der Tabelle und Spalte des Objekts; die Spalte des Tags heißt überall `tag_id` */
const ASSIGNMENTS = [{ table: "contact_tags", owner: "contact_id" }] as const;

const t = schema.tags;

/** Alle Tags von A bis Z mit der Zahl der Zuordnungen */
export async function listTags(q: Db | Tx = db): Promise<Tag[]> {
  const counts = sql.join(
    ASSIGNMENTS.map(({ table }) => sql`select tag_id from ${sql.identifier(table)}`),
    sql` union all `,
  );
  const rows = await q.select({ id: t.id, name: t.name, uses: sql<number>`(select count(*)::int from (${counts}) z where z.tag_id = ${t.id})` }).from(t);
  return sortTags(rows);
}

/** Angeglichener, gültiger Name; sonst ein Fehler am Feld */
export function checkedTagName(text: string): string {
  const name = tagName(text);
  const problem = tagNameProblem(name);
  if (problem) throw new TagError(problem, { felder: ["name"] });
  return name;
}

const exists = (name: string) => new TagError(`Einen Tag „${name}“ gibt es schon. Führe die beiden zusammen, wenn sie dasselbe meinen.`, { felder: ["name"] });

/**
 * Die Tags zu den Namen, fehlende neu angelegt, in der Reihenfolge der Namen und ohne Doppelte. Ein Name, den es in anderer
 * Schreibweise schon gibt („messe“ zu „Messe“), nimmt den vorhandenen Tag.
 */
export async function ensureTags(tx: Tx, names: readonly string[]): Promise<TagRef[]> {
  const checked = names.map(checkedTagName);
  if (checked.length === 0) return [];
  // Klein geschrieben wie im Index, von Postgres: Bei „İ“ oder Schluss-Sigma weicht JavaScripts toLowerCase ab
  const lowered = await tx.execute<{ name: string; key: string }>(
    sql`select n as name, lower(n) as key from unnest(array[${sql.join(
      checked.map((name) => sql`${name}`),
      sql`, `,
    )}]::text[]) with ordinality as u(n, i) order by i`,
  );
  const wanted = new Map<string, string>();
  for (const { name, key } of lowered) if (!wanted.has(key)) wanted.set(key, name);
  const keys = [...wanted.keys()];
  const find = () =>
    tx
      .select({ id: t.id, name: t.name, key: sql<string>`lower(${t.name})` })
      .from(t)
      .where(inArray(sql<string>`lower(${t.name})`, keys));
  const found = await find();
  const known = new Set(found.map((tag) => tag.key));
  const missing = [...wanted].filter(([key]) => !known.has(key)).map(([, name]) => ({ name }));
  // Legt ein anderer denselben Namen gleichzeitig an, gilt seiner
  if (missing.length > 0) await tx.insert(t).values(missing).onConflictDoNothing();
  const byKey = new Map((missing.length > 0 ? await find() : found).map(({ key, ...tag }) => [key, tag]));
  return keys.flatMap((key) => byKey.get(key) ?? []);
}

/** Einen Tag anlegen; gibt es ihn in anderer Schreibweise schon, kommt der vorhandene zurück */
export async function createTag(actor: string, name: string): Promise<TagRef> {
  const checked = checkedTagName(name);
  return withActor(actor, async (tx) => (await ensureTags(tx, [checked]))[0]!);
}

/** Umbenennen; nur die Schreibweise zu ändern („messe“ → „Messe“) geht, ein Name eines anderen Tags nicht */
export async function renameTag(actor: string, id: string, name: string): Promise<void> {
  const checked = checkedTagName(name);
  await withActor(actor, async (tx) => {
    const [current] = await tx.select({ name: t.name }).from(t).where(eq(t.id, id)).for("update");
    if (!current) throw new TagError("Tag nicht gefunden.");
    if (current.name === checked) return;
    const [other] = await tx.select({ id: t.id }).from(t).where(sql`lower(${t.name}) = lower(${checked}) and ${t.id} <> ${id}`);
    if (other) throw exists(checked);
    await tx.update(t).set({ name: checked, updatedAt: sql`now()` }).where(eq(t.id, id));
  }).catch((error: unknown) => {
    if (isUniqueViolation(error, "tags_name_key")) throw exists(checked);
    throw error;
  });
}

/**
 * `from` in `into` aufgehen lassen: Jedes Objekt mit `from` trägt danach `into` (wer beide hatte, nur einmal), `from`
 * ist weg. Das Änderungsprotokoll hält jede neue und jede gelöste Zuordnung fest.
 */
export async function mergeTags(actor: string, from: string, into: string): Promise<void> {
  if (from === into) throw new TagError("Wähle einen anderen Tag zum Zusammenführen.");
  await withActor(actor, async (tx) => {
    const found = await tx
      .select({ id: t.id })
      .from(t)
      .where(inArray(t.id, [from, into]))
      .for("update");
    if (found.length < 2) throw new TagError("Tag nicht gefunden.");
    for (const { table, owner } of ASSIGNMENTS) {
      const [tbl, col] = [sql.identifier(table), sql.identifier(owner)];
      await tx.execute(sql`insert into ${tbl} (${col}, tag_id) select ${col}, ${into} from ${tbl} where tag_id = ${from} on conflict do nothing`);
    }
    await removeTag(tx, from);
  });
}

/** Löst alle Zuordnungen und löscht den Tag; gibt zurück, wie viele Zuordnungen es waren */
export async function deleteTag(actor: string, id: string): Promise<number> {
  return withActor(actor, async (tx) => {
    const [current] = await tx.select({ id: t.id }).from(t).where(eq(t.id, id)).for("update");
    if (!current) throw new TagError("Tag nicht gefunden.");
    return removeTag(tx, id);
  });
}

async function removeTag(tx: Tx, id: string): Promise<number> {
  // Nacheinander in derselben Transaktion, eine Tabelle der Zuordnungen nach der anderen
  const removed: number[] = [];
  for (const { table } of ASSIGNMENTS) removed.push((await tx.execute(sql`delete from ${sql.identifier(table)} where tag_id = ${id} returning id`)).length);
  await tx.delete(t).where(eq(t.id, id));
  return removed.reduce((sum, n) => sum + n, 0);
}
