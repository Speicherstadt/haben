import { bankverbindungenAusIban, compactIban } from "@haben/core";
import { and, eq, not, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { melden } from "../webhooks/index.ts";

/** Als Lieferant geführt oder schon an einem Beleg */
const istLieferant = sql`(${schema.contacts.isSupplier} or exists (select 1 from ${schema.documents} where ${schema.documents.supplierContactId} = ${schema.contacts.id}))`;

/**
 * Trägt die IBAN aus der ersten zugeordneten Zahlung in einen Kontakt ein, der noch gar keine Bankverbindung hat, auch keine
 * deaktivierte (#915): Eine weitere kommt nie still dazu. Ist der Kontakt auch Lieferant, bleibt sie weg: An die IBAN im
 * Kontakt überweist Haben, und eine Zahlung belegt nicht, wem das Konto gehört. Wird der Kontakt erst später Lieferant, hält
 * `ausZahlung` die Überweisung auf, bis jemand die IBAN geprüft hat. False, wenn nichts eingetragen wurde. In der
 * Transaktion des Aufrufers. Die Version erhöht wie bei jeder Änderung der Trigger.
 */
export async function setContactIbanIfEmpty(tx: Tx, id: string, iban: string): Promise<boolean> {
  const bankverbindungen = (bankverbindungenAusIban(iban, []) ?? []).map((b) => ({ ...b, ausZahlung: true }));
  const updated = await tx
    .update(schema.contacts)
    .set({ iban: compactIban(iban), bankverbindungen })
    .where(and(eq(schema.contacts.id, id), eq(schema.contacts.iban, ""), sql`${schema.contacts.bankverbindungen} = '[]'`, not(istLieferant)))
    .returning({ id: schema.contacts.id });
  if (updated.length === 0) return false;
  await melden(tx, "kontakt.geaendert", id);
  return true;
}
