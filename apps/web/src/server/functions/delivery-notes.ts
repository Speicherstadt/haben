import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import {
  cancelDeliveryNote,
  correctDeliveryNote,
  createDeliveryNoteDraft,
  deleteDeliveryNoteDraft,
  deliveryNoteDraftSchema,
  finalizeDeliveryNote,
  getDeliveryNote,
  getOrderConfirmation,
  updateDeliveryNoteDraft,
} from "../modules/rechnungen/index.ts";
import { getContact } from "../modules/stammdaten/index.ts";
import { today } from "../today.ts";
import { detailId } from "./schemas.ts";

/** Lieferscheine zum angenommenen Angebot (#2479) */

export const getDeliveryNoteDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const note = await getDeliveryNote(data);
    if (!note) throw notFound();
    // Im Entwurf stehen die gespeicherten Lieferanschriften des Kunden zur Wahl (#913)
    const contactId = note.status === "draft" ? (await getOrderConfirmation(note.confirmation.id))?.contactId : null;
    const contact = contactId ? await getContact(contactId) : null;
    return { ...note, lieferanschriften: contact?.contact.lieferanschriften ?? [] };
  });

export const newDeliveryNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => createDeliveryNoteDraft(context.user.id, data, today()));

export const saveDeliveryNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), draft: deliveryNoteDraftSchema }))
  .handler(async ({ data, context }) => {
    await updateDeliveryNoteDraft(context.user.id, data.id, data.draft);
    return { ok: true };
  });

export const removeDeliveryNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await deleteDeliveryNoteDraft(context.user.id, data);
    return { ok: true };
  });

export const finalizeDeliveryNoteDraft = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => finalizeDeliveryNote(context.user.id, data));

/** Storno eines festgeschriebenen Lieferscheins (#2711) */
export const cancelDeliveryNoteFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => cancelDeliveryNote(context.user.id, data, today()));

/** Korrektur eines festgeschriebenen Lieferscheins (#2711): öffnet den Entwurf, der ihn ersetzt */
export const correctDeliveryNoteFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => correctDeliveryNote(context.user.id, data, today()));
