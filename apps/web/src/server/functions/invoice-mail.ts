import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  cancelScheduledMail,
  dunningMailDraft,
  invoiceMailDraft,
  invoiceMailSchema,
  outgoingMailSchema,
  planMail,
  quoteMailDraft,
  scheduleDraft,
  sendDunningMail,
  sendInvoiceMail,
  sendQuoteMail,
} from "../modules/rechnungen/index.ts";
import { UserError } from "../errors.ts";
import { verkaufMiddleware } from "../middleware.ts";

const target = z.object({ kind: z.enum(["rechnung", "mahnung", "angebot"]), id: z.uuid() });

/** Rechnung und Angebot kennen Zusatzanhänge zur Auswahl, die Mahnung nicht */
const outgoing = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rechnung"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("mahnung"), id: z.uuid(), mail: outgoingMailSchema }),
  z.object({ kind: z.literal("angebot"), id: z.uuid(), mail: invoiceMailSchema }),
]);

/** Planen lassen sich Rechnung und Angebot, keine Mahnung (#4062) */
const plannable = z.object({ kind: z.enum(["rechnung", "angebot"]), id: z.uuid() });

/** „vertrieb“ versendet Angebote, keine Rechnungen und Mahnungen (#607) */
function nurAngebot(role: string, kind: string) {
  if (role === "vertrieb" && kind !== "angebot") throw new UserError("Rechnungen und Mahnungen versendet der Inhaber.");
}

/** Vorschlag für Empfänger, Betreff und Text samt Anhängen */
export const getMailDraft = createServerFn({ method: "GET" })
  .middleware([verkaufMiddleware])
  .validator(target)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    const { name } = context.user;
    if (data.kind === "rechnung") return invoiceMailDraft(data.id, name);
    if (data.kind === "angebot") return quoteMailDraft(data.id, name);
    return dunningMailDraft(data.id, name);
  });

export const sendDocumentMail = createServerFn({ method: "POST" })
  .middleware([verkaufMiddleware])
  .validator(outgoing)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    return data.kind === "rechnung"
      ? sendInvoiceMail(context.user.id, data.id, data.mail)
      : data.kind === "angebot"
        ? sendQuoteMail(context.user.id, data.id, data.mail)
        : sendDunningMail(context.user.id, data.id, data.mail);
  });

/** Vorgeschlagener Termin und, was schon geplant ist */
export const getScheduleDraft = createServerFn({ method: "GET" })
  .middleware([verkaufMiddleware])
  .validator(plannable)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    return scheduleDraft(data);
  });

/** Plant den Versand oder ändert den geplanten; `hour` ist die volle Stunde in Berliner Zeit */
export const planDocumentMail = createServerFn({ method: "POST" })
  .middleware([verkaufMiddleware])
  .validator(plannable.extend({ mail: invoiceMailSchema, date: z.iso.date(), hour: z.number().int().min(0).max(23) }))
  .handler(async ({ data: { kind, id, mail, date, hour }, context }) => {
    nurAngebot(context.user.role, kind);
    await planMail(context.user.id, { kind, id }, mail, { date, hour });
  });

export const cancelPlannedMail = createServerFn({ method: "POST" })
  .middleware([verkaufMiddleware])
  .validator(plannable)
  .handler(async ({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    await cancelScheduledMail(context.user.id, data);
  });
