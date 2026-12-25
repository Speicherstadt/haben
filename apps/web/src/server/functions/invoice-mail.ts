import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  dunningMailDraft,
  invoiceMailDraft,
  invoiceMailSchema,
  offeneRechnungenMailDraft,
  outgoingMailSchema,
  quoteMailDraft,
  sendDunningMail,
  sendInvoiceMail,
  sendOffeneRechnungenMail,
  sendQuoteMail,
  uebersichtMailSchema,
} from "../modules/rechnungen/index.ts";
import { UserError } from "../errors.ts";
import { verkaufMiddleware } from "../middleware.ts";

/** Bei der Übersicht offener Rechnungen (#4060) ist `id` der Kontakt, sonst der Beleg */
const target = z.object({ kind: z.enum(["rechnung", "mahnung", "angebot", "uebersicht"]), id: z.uuid() });

/** Rechnung und Angebot kennen Zusatzanhänge zur Auswahl, die Mahnung nicht */
const outgoing = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rechnung"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("mahnung"), id: z.uuid(), mail: outgoingMailSchema }),
  z.object({ kind: z.literal("angebot"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("uebersicht"), id: z.uuid(), mail: uebersichtMailSchema }),
]);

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
    if (data.kind === "uebersicht") return offeneRechnungenMailDraft(data.id, name);
    return dunningMailDraft(data.id, name);
  });

export const sendDocumentMail = createServerFn({ method: "POST" })
  .middleware([verkaufMiddleware])
  .validator(outgoing)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    const { id: actor } = context.user;
    if (data.kind === "rechnung") return sendInvoiceMail(actor, data.id, data.mail);
    if (data.kind === "angebot") return sendQuoteMail(actor, data.id, data.mail);
    if (data.kind === "uebersicht") return sendOffeneRechnungenMail(actor, data.id, data.mail);
    return sendDunningMail(actor, data.id, data.mail);
  });
