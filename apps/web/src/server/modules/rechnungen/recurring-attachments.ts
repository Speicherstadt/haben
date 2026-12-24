import { and, asc, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { attachStoredToInvoice } from "./attachments.ts";
import { attachmentStore, type Attachment } from "./attachment-store.ts";
import type { DraftInput } from "./draft-schema.ts";
import { insertDraft } from "./invoice-drafts.ts";
import { RecurringError } from "./recurring-error.ts";

/**
 * Anhänge an der Vorlage einer wiederkehrenden Rechnung (#2165): gleichbleibende wie AGB für jede Rechnung, und solche für
 * einen Zeitraum wie der Leistungsnachweis des Monats nur für die nächste. Der Lauf hängt sie an die Rechnung des Termins,
 * dort gelten sie wie jeder andere Anhang (attachments.ts). Ändert sich die Vorlage, bleiben bestehende Rechnungen, wie sie sind.
 */

const t = schema.recurringInvoiceAttachments;

/** Sperrt die Vorlage gegen einen gleichzeitigen Lauf: Dessen neue Rechnung sperrt dieselbe Zeile über den Fremdschlüssel */
async function lockTemplate(tx: Tx, id: string): Promise<void> {
  const r = schema.recurringInvoices;
  const [found] = await tx.select({ id: r.id }).from(r).where(eq(r.id, id)).for("update");
  if (!found) throw new RecurringError("Vorlage nicht gefunden.");
}

/** Beide Arten in einer Tabelle: Dieselbe Datei hängt nur einmal, und die Höchstzahl gilt zusammen, weil alle an eine Rechnung kommen */
const storeFor = (nextOnly: boolean) =>
  attachmentStore({
    kind: null,
    table: t,
    owner: t.recurringId,
    ownerValues: (recurringId) => ({ recurringId, nextOnly }),
    lockDraft: lockTemplate,
    fail: (message) => new RecurringError(message),
    perOwner: "je Vorlage",
    ofOwner: "zu dieser Vorlage",
  });

const always = storeFor(false);

/** Hängt eine PDF-Datei an die Vorlage, die jede Rechnung bekommt */
export const addRecurringAttachment = always.add;

/** Hängt eine PDF-Datei an die Vorlage, die nur die nächste Rechnung bekommt */
export const addNextInvoiceAttachment = storeFor(true).add;

/** Nimmt einen Anhang beider Arten von der Vorlage; Rechnungen, die ihn schon haben, behalten ihn samt Datei */
export const removeRecurringAttachment = always.remove;

/** Datei eines Anhangs beider Arten zum Ansehen und Herunterladen */
export const loadRecurringAttachment = always.load;

/** Dateien der Anhänge einer Vorlage, bevor sie gelöscht wird */
export const recurringAttachmentFiles = always.files;

export async function listRecurringAttachments(recurringId: string): Promise<(Attachment & { nextOnly: boolean })[]> {
  return db
    .select({ id: t.id, filename: t.filename, size: t.size, sha256: t.sha256, createdAt: t.createdAt, nextOnly: t.nextOnly })
    .from(t)
    .where(eq(t.recurringId, recurringId))
    .orderBy(asc(t.createdAt), asc(t.id));
}

/**
 * Legt den Entwurf eines Termins samt den Anhängen der Vorlage an, in einer Transaktion: Was nur für die nächste Rechnung
 * gilt, verlässt dabei die Vorlage, bleibt aber dort, wenn der Entwurf nicht entsteht. Ab dem Anlegen hält der
 * Fremdschlüssel der Rechnung die Vorlage gesperrt (lockTemplate), bis dahin kann kein Anhang dazukommen und verloren gehen.
 */
export async function createRecurringDraft(actor: string, recurringId: string, recurringDate: string, input: DraftInput): Promise<string> {
  return withActor(actor, async (tx) => {
    const { id } = await insertDraft(tx, input, { recurringId, recurringDate });
    await attachStoredToInvoice(tx, id, await always.list(recurringId, tx));
    await tx.delete(t).where(and(eq(t.recurringId, recurringId), eq(t.nextOnly, true)));
    return id;
  });
}
