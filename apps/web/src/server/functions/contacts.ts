import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { contactHistory } from "../modules/archiv/index.ts";
import {
  contactCount,
  contactSchema,
  createContact,
  findContactsByUstId,
  getContact,
  lieferanschriftenSchema,
  listContacts,
  setContactArchived,
  setLieferanschriften,
  updateContact,
} from "../modules/stammdaten/index.ts";
import { listTags, tagsOfContacts } from "../modules/tags/index.ts";
import { authMiddleware } from "../middleware.ts";
import { today } from "../today.ts";
import { detailId, yearSchema } from "./schemas.ts";

export const getContacts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      archived: z.boolean().default(false),
      query: z.string().trim().max(100).optional(),
      role: z.enum(["kunde", "lieferant"]).optional(),
      /** Nur Kontakte mit mindestens einem dieser Tags (#2377) */
      tags: z.array(z.uuid()).max(50).default([]),
    }),
  )
  .handler(async ({ data }) => {
    const [contacts, gesamt, tags] = await Promise.all([listContacts(data.archived, data.role, data.query, data.tags), contactCount(), listTags()]);
    const byContact = await tagsOfContacts(contacts.map((contact) => contact.id));
    return { contacts: contacts.map((contact) => ({ ...contact, tags: byContact.get(contact.id) ?? [] })), gesamt, tags };
  });

/** Hinweis beim Eintippen einer USt-IdNr.: gibt es sie schon bei einem Kontakt, gleich welcher Rolle? */
export const findContactsByUstIdFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ ustId: z.string().max(40), excludeId: z.uuid().optional(), isCustomer: z.boolean().optional(), isSupplier: z.boolean().optional() }))
  .handler(({ data }) => findContactsByUstId(data.ustId, data.excludeId, { isCustomer: data.isCustomer, isSupplier: data.isSupplier }));

export const getContactDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const result = await getContact(data);
    if (!result) throw notFound();
    const [tags, allTags] = await Promise.all([tagsOfContacts([data]), listTags()]);
    return { ...result, tags: tags.get(data) ?? [], allTags };
  });

/** Rechnungen und Belege des Kontakts mit Summen je Jahr, aus Haben und dem Altbestand (#587); nur lesend */
export const getContactHistory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { id: string; year?: number }) => ({ id: detailId(input.id), year: yearSchema.optional().parse(input.year) }))
  .handler(({ data }) => contactHistory(data.id, today(), data.year));

export const saveContact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid().nullable(), contact: contactSchema }))
  .handler(async ({ data, context }) => {
    const saved = data.id ? await updateContact(context.user.id, data.id, data.contact) : await createContact(context.user.id, data.contact);
    return { id: saved.id };
  });

export const archiveContact = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), archived: z.boolean() }))
  .handler(async ({ data, context }) => {
    await setContactArchived(context.user.id, data.id, data.archived);
    return { ok: true };
  });

/** Gespeicherte Lieferanschriften des Kontakts (#913): die ganze Liste, wie die Karte sie nach jeder Änderung schickt */
export const saveLieferanschriften = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), lieferanschriften: lieferanschriftenSchema }))
  .handler(async ({ data, context }) => {
    await setLieferanschriften(context.user.id, data.id, data.lieferanschriften);
    return { ok: true };
  });
