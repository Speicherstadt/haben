import { asc, inArray } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

/**
 * Sperrt Kontakte, die der Vorgang gleich ändert oder auf die er gleich verweist, nach ihrer id und vor dem ersten Schreiben.
 * Danach hält er die Audit-Kette; sperrte er den Kontakt erst dann, warteten er und eine Änderung daran im Kreis (#4049,
 * docs/architektur.md: Reihenfolge der Sperren). `no key update` statt `update`: Belege, die nur auf den Kontakt verweisen,
 * halten die Kette oft schon und dürfen hier nicht warten. Erst das Schreiben von Debitor oder Kreditor (Unique-Index) wartet
 * auf neue Verweise.
 */
export async function lockContacts(tx: Tx, ids: readonly string[]): Promise<void> {
  const { contacts } = schema;
  if (ids.length > 0) await tx.select({ id: contacts.id }).from(contacts).where(inArray(contacts.id, ids)).orderBy(asc(contacts.id)).for("no key update");
}
