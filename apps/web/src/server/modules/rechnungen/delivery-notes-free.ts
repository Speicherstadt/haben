import { inMillis, invoiceLineInputSchema, ITEM_NUMBER_MAX, LINE_DETAIL_MAX, LINE_QUANTITY_MAX } from "@haben/core";
import type { Buyer } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { datumImBereich } from "../../../lib/jahre.ts";
import { schema, type Db, type Tx } from "../../db/index.ts";
import type { DeliveryNoteLineRef } from "../../db/schema.ts";
import { assertKnownUnit, deliveryAddressSchema, loadCompany } from "../stammdaten/index.ts";
import { DeliveryNoteError } from "./delivery-note-error.ts";
import { buyerFrom, sellerFrom } from "./invoice-document.ts";
import { deliveryNoteContent } from "./order-documents.ts";

/*
 * Freier Lieferschein ohne Auftragsbestätigung (#390), etwa für ein Demo- oder Leihgerät. Der Entwurf trägt Empfänger
 * und Positionen selbst: einen Kontakt oder einen eingetippten Empfänger, der nur in diesem Beleg steht, und Positionen
 * mit Bezeichnung, Menge und Einheit, ohne Preise. Nummer, Festschreiben, Storno und Korrektur wie beim Lieferschein zur
 * Bestätigung (delivery-notes.ts); einen Abgleich gelieferter Mengen gibt es ohne Bestätigung nicht.
 */

export const date = datumImBereich();

/**
 * Bezeichnung, Menge und Einheit mit den Grenzen und Meldungen der Rechnungsposition; Beschreibung und Artikelnummer wie
 * im Entwurf der Rechnung, hier optional. Mindestens ein Tausendstel: Eine Position ohne Menge stünde nicht auf dem
 * Lieferschein und fiele still weg
 */
const freeLineSchema = z.strictObject({
  description: invoiceLineInputSchema.shape.description,
  detail: z.string().trim().max(LINE_DETAIL_MAX).optional(),
  itemNumber: z.string().trim().max(ITEM_NUMBER_MAX, `Artikelnummer höchstens ${ITEM_NUMBER_MAX} Zeichen`).optional(),
  quantity: inMillis(z.number().int().min(1).max(LINE_QUANTITY_MAX)).describe("Menge in Tausendsteln: 1 Stück = 1000"),
  unit: invoiceLineInputSchema.shape.unit,
});

export const freeDeliveryNoteDraftSchema = z
  .strictObject({
    issueDate: date,
    deliveryDate: date,
    note: z.string().max(5000),
    /** null = die des Empfängers */
    deliveryAddress: deliveryAddressSchema.nullable(),
    /** Kunde aus den Kontakten oder `recipient`; beide null, solange noch keiner gewählt ist */
    contactId: z.uuid().nullable(),
    recipient: deliveryAddressSchema.nullable(),
    lines: z.array(freeLineSchema).max(500),
  })
  .refine((input) => input.contactId === null || input.recipient === null, {
    message: "Entweder einen Kontakt wählen oder einen Empfänger ohne Kontakt angeben.",
    path: ["recipient"],
  });
export type FreeDeliveryNoteDraftInput = z.input<typeof freeDeliveryNoteDraftSchema>;

/** Positionen in der Form des Entwurfs, `position` laufend ab 1; unbekannte Einheiten lehnt sie ab */
export async function freeLines(q: Db | Tx, lines: z.output<typeof freeLineSchema>[]): Promise<DeliveryNoteLineRef[]> {
  for (const unit of new Set(lines.map((line) => line.unit))) await assertKnownUnit(unit, q);
  return lines.map((line, i) => freeLine({ ...line, position: i + 1 }));
}

/** Eine Position ohne leere Felder; auch für die Korrektur aus dem gespeicherten Dokument */
export function freeLine(line: { position: number; description: string; detail?: string; itemNumber?: string; quantity: number; unit: string }) {
  return {
    position: line.position,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    ...(line.detail ? { detail: line.detail } : {}),
    ...(line.itemNumber ? { itemNumber: line.itemNumber } : {}),
  } satisfies DeliveryNoteLineRef;
}

type Draft = typeof schema.deliveryNoteDrafts.$inferSelect;

/** Empfänger des freien Entwurfs als Käufer: der Kontakt von heute oder der eingetippte; null, solange keiner gewählt ist */
async function recipientOf(q: Db | Tx, draft: Draft): Promise<{ buyer: Buyer; language: "de" | "en" } | null> {
  if (draft.contactId) {
    const [contact] = await q.select().from(schema.contacts).where(eq(schema.contacts.id, draft.contactId));
    if (!contact) throw new DeliveryNoteError("Kontakt nicht gefunden.");
    return { buyer: buyerFrom(contact), language: contact.language };
  }
  return draft.recipient ? { buyer: draft.recipient, language: "de" } : null;
}

/** Inhalt des freien Lieferscheins aus dem Entwurf, ohne Positionen mit Menge 0; null ohne Empfänger */
export async function freeDraftContent(q: Db | Tx, draft: Draft) {
  const recipient = await recipientOf(q, draft);
  if (!recipient) return null;
  const lines = draft.lines.filter((line) => line.quantity > 0);
  return deliveryNoteContent(
    q,
    null,
    {
      date: draft.issueDate,
      deliveryDate: draft.deliveryDate,
      serviceFrom: null,
      seller: sellerFrom(await loadCompany(q)),
      buyer: recipient.buyer,
      contactId: draft.contactId,
      language: recipient.language,
      groupedNumbering: false,
      references: {},
      deliveryAddress: draft.deliveryAddress,
      lines: lines.map((line) => ({
        description: line.description ?? "",
        detail: line.detail ?? "",
        itemNumber: line.itemNumber ?? "",
        quantity: line.quantity,
        unit: line.unit ?? "",
        heading: "",
        subtotalAfter: false,
      })),
    },
    draft.note,
  );
}
