import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  dunningMailDraft,
  invoiceMailDraft,
  invoiceMailSchema,
  offeneRechnungenMailDraft,
  outgoingMailSchema,
  quoteMailDraft,
  ratenzahlungMailDraft,
  sendDunningMail,
  sendInvoiceMail,
  sendOffeneRechnungenMail,
  sendQuoteMail,
  sendRatenzahlungMail,
  uebersichtMailSchema,
} from "../modules/rechnungen/index.ts";
import { UserError } from "../errors.ts";
import { verkaufMiddleware } from "../middleware.ts";

/** Bei der Übersicht offener Rechnungen (#4060) ist `id` der Kontakt, sonst der Beleg */
const target = z.object({ kind: z.enum(["rechnung", "mahnung", "angebot", "nachfassen", "uebersicht", "ratenzahlung"]), id: z.uuid() });

/** Rechnung und Angebot kennen Zusatzanhänge zur Auswahl, Mahnung und Ratenzahlung (#4065) nicht */
const outgoing = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rechnung"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("mahnung"), id: z.uuid(), mail: outgoingMailSchema }),
  z.object({ kind: z.literal("angebot"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("nachfassen"), id: z.uuid(), mail: invoiceMailSchema }),
  z.object({ kind: z.literal("uebersicht"), id: z.uuid(), mail: uebersichtMailSchema }),
  z.object({ kind: z.literal("ratenzahlung"), id: z.uuid(), mail: outgoingMailSchema }),
]);

/** „vertrieb“ versendet Angebote, keine Rechnungen und Mahnungen (#607) */
function nurAngebot(role: string, kind: string) {
  if (role === "vertrieb" && kind !== "angebot" && kind !== "nachfassen") throw new UserError("Rechnungen und Mahnungen versendet der Inhaber.");
}

/** Vorschlag für Empfänger, Betreff und Text samt Anhängen */
export const getMailDraft = createServerFn({ method: "GET" })
  .middleware([verkaufMiddleware])
  .validator(target)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    const { name } = context.user;
    if (data.kind === "rechnung") return invoiceMailDraft(data.id, name);
    if (data.kind === "mahnung") return dunningMailDraft(data.id, name);
    if (data.kind === "uebersicht") return offeneRechnungenMailDraft(data.id, name);
    if (data.kind === "ratenzahlung") return ratenzahlungMailDraft(data.id, name);
    return quoteMailDraft(data.id, name, data.kind);
  });

export const sendDocumentMail = createServerFn({ method: "POST" })
  .middleware([verkaufMiddleware])
  .validator(outgoing)
  .handler(({ data, context }) => {
    nurAngebot(context.user.role, data.kind);
    if (data.kind === "rechnung") return sendInvoiceMail(context.user.id, data.id, data.mail);
    if (data.kind === "mahnung") return sendDunningMail(context.user.id, data.id, data.mail);
    if (data.kind === "uebersicht") return sendOffeneRechnungenMail(context.user.id, data.id, data.mail);
    if (data.kind === "ratenzahlung") return sendRatenzahlungMail(context.user.id, data.id, data.mail);
    return sendQuoteMail(context.user.id, data.id, data.mail, data.kind);
  });
