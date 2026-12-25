import { eq } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { noteIdsOf } from "./delivery-note-billed.ts";
import type { Invoice } from "./invoices.ts";

const NEXT_STEP = "lege ihn mit „Ersatzrechnung erstellen“ neu an";

/**
 * Der Ersatz rechnet dieselbe Leistung ab, also auch dieselben Lieferscheine und Positionen der Auftragsbestätigung (#3546).
 * Fehlt der Bezug, etwa an einem Entwurf der REST-API, zählte die Leistung dort nicht als berechnet.
 */
export async function replacementReferenceProblem(q: Db | Tx, invoice: Invoice, original: Invoice): Promise<string | null> {
  const l = schema.invoiceLines;
  const linesOf = (id: string) => q.select({ deliveryNoteId: l.deliveryNoteId, position: l.confirmationPosition }).from(l).where(eq(l.invoiceId, id));
  const [before, after] = [await linesOf(original.id), await linesOf(invoice.id)];
  const notes = noteIdsOf(after);
  if (noteIdsOf(before).some((id) => !notes.includes(id))) return `Dem Ersatz fehlt der Bezug zu den Lieferscheinen der bisherigen Rechnung; ${NEXT_STEP}`;
  const missing = before.some((line) => line.position !== null && !after.some((other) => other.position === line.position));
  return invoice.orderConfirmationId !== original.orderConfirmationId || missing
    ? `Dem Ersatz fehlt der Bezug zur Auftragsbestätigung der bisherigen Rechnung; ${NEXT_STEP}`
    : null;
}
