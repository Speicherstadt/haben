import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { contactRoleProblem } from "../stammdaten/index.ts";
import { openAbschlaege } from "./advance-deductions.ts";
import { noteIdsOf } from "./delivery-note-billed.ts";
import type { DraftInput } from "./draft-schema.ts";
import { InvoiceError } from "./invoice-error.ts";
import { QuoteError } from "./quote-error.ts";

type Entwurfsfehler = typeof InvoiceError | typeof QuoteError;

/** „vertrieb“ sieht nur Kunden (#607): Einen anderen neu gewählten Kontakt nennt die Meldung nicht, der gespeicherte bleibt wählbar */
async function pruefeKontakt(contactId: string | null, bisher: string | null | undefined, Fehler: Entwurfsfehler): Promise<void> {
  if (!contactId || contactId === bisher || !(await contactRoleProblem(db, contactId, "kunde"))) return;
  throw new Fehler("Dieser Kontakt lässt sich nicht wählen. Bitte wähle einen Kunden.", { felder: ["contactId"] });
}

/** Angebotsentwurf von „vertrieb“ vor dem Speichern */
export async function pruefeVertriebsangebot(id: string | null, { contactId }: { contactId: string | null }): Promise<void> {
  const [bisher] = id ? await db.select({ contactId: schema.quotes.contactId }).from(schema.quotes).where(eq(schema.quotes.id, id)) : [];
  await pruefeKontakt(contactId, bisher?.contactId, QuoteError);
}

/**
 * „vertrieb“ sieht keine festgeschriebenen Rechnungen (#607). Bezüge darauf nimmt Haben beim Speichern nur an, soweit der
 * Editor sie dieser Rolle zeigt: offene Abschläge und die ersetzte Rechnung, die der Inhaber am Entwurf gesetzt hat. Ebenso
 * bleiben nur Lieferscheine, die schon am Entwurf stehen: Das Entwurfs-PDF nennt Nummer und Lieferdatum. Die Meldungen
 * nennen weder Rechnung noch Lieferschein.
 */
export async function pruefeVertriebsentwurf(
  id: string | null,
  draft: Pick<DraftInput, "contactId" | "variant" | "deducts" | "replacesInvoiceId" | "lines">,
): Promise<void> {
  const { contactId, replacesInvoiceId, id: rechnung } = schema.invoices;
  const [bisher] = id ? await db.select({ contactId, replacesInvoiceId }).from(schema.invoices).where(eq(rechnung, id)) : [];
  await pruefeKontakt(draft.contactId, bisher?.contactId, InvoiceError);
  if (draft.replacesInvoiceId && bisher?.replacesInvoiceId !== draft.replacesInvoiceId) {
    throw new InvoiceError("Eine frühere Rechnung ersetzen kann nur der Inhaber.");
  }
  const lieferscheine = noteIdsOf(draft.lines);
  if (lieferscheine.length > 0) {
    const { deliveryNoteId, invoiceId } = schema.invoiceLines;
    const vorhandene = id ? noteIdsOf(await db.select({ deliveryNoteId }).from(schema.invoiceLines).where(eq(invoiceId, id))) : [];
    if (lieferscheine.some((lieferschein) => !vorhandene.includes(lieferschein))) {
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
