import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { openAbschlaege } from "./advance-deductions.ts";
import { noteIdsOf } from "./delivery-note-billed.ts";
import type { DraftInput } from "./draft-schema.ts";
import { InvoiceError } from "./invoice-error.ts";

/**
 * „vertrieb“ sieht keine festgeschriebenen Rechnungen (#607). Bezüge darauf nimmt Haben beim Speichern nur an, soweit der
 * Editor sie dieser Rolle zeigt: offene Abschläge und die ersetzte Rechnung, die der Inhaber am Entwurf gesetzt hat. Ebenso
 * bleiben nur Lieferscheine, die schon am Entwurf stehen: Das Entwurfs-PDF nennt Nummer und Lieferdatum. Die Meldungen
 * nennen weder Rechnung noch Lieferschein.
 */
export async function pruefeVertriebsentwurf(id: string | null, draft: Pick<DraftInput, "variant" | "deducts" | "replacesInvoiceId" | "lines">): Promise<void> {
  if (draft.replacesInvoiceId) {
    const { replacesInvoiceId, id: rechnung } = schema.invoices;
    const [bisher] = id ? await db.select({ replacesInvoiceId }).from(schema.invoices).where(eq(rechnung, id)) : [];
    if (bisher?.replacesInvoiceId !== draft.replacesInvoiceId) throw new InvoiceError("Eine frühere Rechnung ersetzen kann nur der Inhaber.");
  }
  const lieferscheine = noteIdsOf(draft.lines);
  if (lieferscheine.length > 0) {
    const { deliveryNoteId, invoiceId } = schema.invoiceLines;
    const bisher = id ? noteIdsOf(await db.select({ deliveryNoteId }).from(schema.invoiceLines).where(eq(invoiceId, id))) : [];
    if (lieferscheine.some((lieferschein) => !bisher.includes(lieferschein))) {
      throw new InvoiceError("Einen Lieferschein kann nur der Inhaber einer Position zuordnen. Bitte die Seite neu laden oder die Position neu anlegen.");
    }
  }
  if (draft.variant !== "schluss" || !draft.deducts?.length) return;
  const offen = new Set((await openAbschlaege(id)).map((abschlag) => abschlag.id));
  if (draft.deducts.some((abschlag) => !offen.has(abschlag))) {
    throw new InvoiceError("Eine gewählte Abschlagsrechnung lässt sich nicht abziehen. Bitte die Seite neu laden und die Abschläge neu wählen.", {
      felder: ["deducts"],
    });
  }
}
