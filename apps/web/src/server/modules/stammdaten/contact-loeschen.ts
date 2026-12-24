import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { withActor } from "../../db/actor.ts";
import { db, type Db, schema, type Tx } from "../../db/index.ts";
import { ContactError } from "./contact-feldpruefung.ts";

/*
 * Kontakte löschen (#3830): nur, solange nichts auf den Kontakt verweist, sonst bleibt das Archivieren. Ansprechpartner
 * und Tags gehen mit. Stehen bleiben die Versionen (contact_versions) und die Antworten des BZSt (ustid_bestaetigungen):
 * Beide Tabellen sind nur anhängbar und haben deshalb keinen Fremdschlüssel auf contacts (Migration 0585).
 */

/** Was auf einen Kontakt verweisen kann, mit dem Namen für die Meldung; ein Test vergleicht die Spalten mit den Fremdschlüsseln */
export const CONTACT_REFERENCES: { label: string; columns: PgColumn[] }[] = [
  { label: "Rechnungen", columns: [schema.invoices.contactId, schema.invoices.numberContactId, schema.invoiceNumberCounters.contactId] },
  { label: "Angebote", columns: [schema.quotes.contactId, schema.quotes.numberContactId, schema.quoteNumberCounters.contactId] },
  { label: "Auftragsbestätigungen", columns: [schema.orderConfirmations.contactId, schema.orderConfirmationNumberCounters.contactId] },
  { label: "Lieferscheine", columns: [schema.deliveryNotes.contactId, schema.deliveryNoteDrafts.contactId, schema.deliveryNoteNumberCounters.contactId] },
  { label: "wiederkehrende Rechnungen", columns: [schema.recurringInvoices.contactId] },
  { label: "SEPA-Mandate", columns: [schema.sepaMandates.contactId] },
  { label: "Belege", columns: [schema.documents.supplierContactId] },
  { label: "Dauerbelege", columns: [schema.recurringDocuments.supplierContactId] },
  { label: "Zeiteinträge", columns: [schema.serviceEntries.contactId] },
  { label: "Rabatte an Artikeln", columns: [schema.articleDiscounts.contactId] },
  { label: "Textbausteine", columns: [schema.textBlocks.contactId] },
  { label: "DATEV-Export", columns: [schema.datevPersonenkonten.contactId] },
  { label: "Altbestand", columns: [schema.legacyOrderDocuments.contactId, schema.legacyDunnings.contactId, schema.lexofficeVouchers.contactId] },
];

/** Die Store-Gesellschaft einer App-Store-Anbindung steht in deren Einstellungen, ohne Fremdschlüssel */
const storeReference = (id: string): { label: string; found: SQL } => {
  const { storeConnections } = schema;
  return { label: "App-Store-Anbindung", found: sql`exists (select 1 from ${storeConnections} where ${storeConnections.config} ->> 'contactId' = ${id})` };
};

/** Was auf den Kontakt verweist und das Löschen verhindert; leer = löschbar */
export async function contactUsage(id: string, executor: Pick<Db | Tx, "execute"> = db): Promise<string[]> {
  const references = CONTACT_REFERENCES.map(({ label, columns }) => {
    const found = columns.map((column) => sql`exists (select 1 from ${column.table} where ${column} = ${id})`);
    return { label, found: sql.join(found, sql` or `) };
  });
  const checks = [...references, storeReference(id)].map(({ label, found }, index) => sql`select ${index}::int as nr, ${label}::text as label where ${found}`);
  const rows = await executor.execute<{ label: string }>(sql`${sql.join(checks, sql` union all `)} order by nr`);
  return rows.map((row) => row.label);
}

/**
 * Löscht einen Kontakt, auf den nichts verweist. `for update` wartet auf einen Entwurf, der ihn gerade wählt; die Abfrage
 * danach sieht ihn. Der letzte Stand bleibt im Audit-Log.
 */
export async function deleteContact(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [contact] = await tx.select({ name: schema.contacts.name }).from(schema.contacts).where(eq(schema.contacts.id, id)).for("update");
    if (!contact) throw new ContactError("Kontakt nicht gefunden.");
    const usage = await contactUsage(id, tx);
    if (usage.length > 0) throw new ContactError(`„${contact.name}“ lässt sich nur archivieren, denn darauf verweisen: ${usage.join(", ")}.`);
    await tx.delete(schema.contactPersons).where(eq(schema.contactPersons.contactId, id));
    await tx.delete(schema.contacts).where(eq(schema.contacts.id, id));
  });
}

/** Name des Kontakts zu einer Zeile, die sein Löschen überdauert: der heutige, nach dem Löschen der aus der letzten Version */
export const contactNameOf = (contactId: PgColumn): SQL<string> => {
  const { contacts, contactVersions } = schema;
  return sql<string>`coalesce((select ${contacts.name} from ${contacts} where ${contacts.id} = ${contactId}),
    (select ${contactVersions.data} ->> 'name' from ${contactVersions} where ${contactVersions.contactId} = ${contactId} order by ${contactVersions.version} desc limit 1))`;
};

/** IDs aller gelöschten Kontakte und Ansprechpartner aus dem Audit-Log, damit der Abgleich per CardDAV sie als entfernt meldet */
export async function listDeletedContactIds(): Promise<string[]> {
  const { auditLog } = schema;
  const rows = await db
    .select({ id: auditLog.rowId })
    .from(auditLog)
    .where(and(inArray(auditLog.tableName, ["contacts", "contact_persons"]), eq(auditLog.action, "DELETE")));
  return rows.flatMap(({ id }) => id ?? []);
}
