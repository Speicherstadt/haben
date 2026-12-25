import { asc, inArray } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

/**
 * Sperrt Kontakte nach ihrer id, vor dem Nummernkreis und dem ersten Schreiben. Danach hält der Vorgang die Audit-Kette;
 * bräuchte er den Kontakt erst dann, über einen Fremdschlüssel oder zum Ändern, warteten er und eine Änderung daran im
 * Kreis (#4049, docs/architektur.md: Reihenfolge der Sperren).
 * - `key share`: Der Vorgang verweist auf den Kontakt, etwa ein Beleg
 * - `no key update`: Er ändert daran ein Feld
 * - `update`: Er ändert Kundennummer, Debitor oder Kreditor (Unique-Index), das verträgt sich auch mit keinem Verweis
 */
export async function lockContacts(tx: Tx, ids: readonly (string | null)[], staerke: "key share" | "no key update" | "update"): Promise<void> {
  const { contacts } = schema;
  const kontakte = ids.filter((id) => id !== null);
  if (kontakte.length > 0) await tx.select({ id: contacts.id }).from(contacts).where(inArray(contacts.id, kontakte)).orderBy(asc(contacts.id)).for(staerke);
}
