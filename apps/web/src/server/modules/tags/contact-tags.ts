import { sortTags, type TagRef } from "@haben/core";
import { and, eq, inArray, notInArray, type SQL, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { ensureTags, TagError } from "./tags.ts";

const ct = schema.contactTags;

/**
 * Die Tags eines Kontakts sind danach genau die zu `names`; fehlende Tags entstehen dabei. Entfernt nur, was nicht mehr
 * dabei ist, damit das Änderungsprotokoll keine gleichbleibende Zuordnung als gelöst und neu führt. Läuft in der Transaktion
 * des Aufrufers (Speichern des Kontakts).
 */
export async function writeContactTags(tx: Tx, contactId: string, names: readonly string[]): Promise<TagRef[]> {
  const tags = await ensureTags(tx, names);
  const ids = tags.map((tag) => tag.id);
  await tx.delete(ct).where(and(eq(ct.contactId, contactId), ids.length > 0 ? notInArray(ct.tagId, ids) : undefined));
  if (ids.length > 0) {
    await tx
      .insert(ct)
      .values(ids.map((tagId) => ({ contactId, tagId })))
      .onConflictDoNothing();
  }
  return sortTags(tags);
}

/** Wie `writeContactTags`, als eigene Änderung */
export async function setContactTags(actor: string, contactId: string, names: readonly string[]): Promise<TagRef[]> {
  return withActor(actor, async (tx) => {
    const [contact] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.id, contactId));
    if (!contact) throw new TagError("Kontakt nicht gefunden.");
    return writeContactTags(tx, contactId, names);
  });
}

/** Die Tags je Kontakt, von A bis Z; ein Kontakt ohne Tags fehlt in der Map */
export async function tagsOfContacts(contactIds: readonly string[], q: Db | Tx = db): Promise<Map<string, TagRef[]>> {
  if (contactIds.length === 0) return new Map();
  const rows = await q
    .select({ contactId: ct.contactId, id: schema.tags.id, name: schema.tags.name })
    .from(ct)
    .innerJoin(schema.tags, eq(schema.tags.id, ct.tagId))
    .where(inArray(ct.contactId, [...contactIds]));
  const byContact = new Map<string, TagRef[]>();
  for (const { contactId, ...tag } of rows) byContact.set(contactId, [...(byContact.get(contactId) ?? []), tag]);
  for (const [id, tags] of byContact) byContact.set(id, sortTags(tags));
  return byContact;
}

/** Filter der Kontaktliste: Kontakte mit mindestens einem der Tags (ODER, #2377) */
export function contactHasAnyTag(contactId: SQL | typeof schema.contacts.id, tagIds: readonly string[]): SQL {
  return sql`exists (select 1 from ${ct} where ${ct.contactId} = ${contactId} and ${inArray(ct.tagId, [...tagIds])})`;
}
