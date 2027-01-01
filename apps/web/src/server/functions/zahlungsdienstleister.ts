import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import {
  abrufen,
  bankgutschriftenNachholen,
  entferneVerbindung,
  speichereVerbindung,
  verbindungenUebersicht,
  verbindungSchema,
  zugangPruefen,
  starteOAuth,
  oauthStand,
} from "../modules/zahlungsdienstleister/index.ts";

/** Verbindungen zu Zahlungsdienstleistern über ihre API (#1729), eingerichtet auf der Bankseite (#1951) */

const idSchema = z.object({ id: z.uuid() });

export const getPspSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => verbindungenUebersicht());

export const savePspConnectionFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(verbindungSchema)
  .handler(async ({ data, context }) => speichereVerbindung(context.user.id, data));

export const removePspConnectionFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idSchema)
  .handler(async ({ data, context }) => {
    await entferneVerbindung(context.user.id, data.id);
    return { ok: true };
  });

export const syncPspNow = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idSchema)
  .handler(async ({ data, context }) => abrufen(context.user.id, data.id));

/** „Bankgutschriften nachholen …“ an einer Verbindung (#2504) */
export const backfillPspBankCreditsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idSchema.extend({ von: z.iso.date(), bis: z.iso.date() }))
  .handler(async ({ data, context }) => bankgutschriftenNachholen(context.user.id, data));

/** Schritt „Zugang“ der Einrichtung: prüft den Zugang beim Anbieter, ohne etwas zu speichern */
export const checkPspAccessFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(verbindungSchema.pick({ provider: true, eingabe: true, config: true }))
  .handler(async ({ data, context }) => zugangPruefen(data.provider, data.eingabe, data.config, context.user.id));

export const startPspOAuthFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(verbindungSchema.pick({ id: true, provider: true, eingabe: true, config: true }))
  .handler(async ({ data, context }) => starteOAuth(context.user.id, data.provider, data.eingabe, data.config, new Date(), data.id));

export const getPspOAuthFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ ticket: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data, context }) => oauthStand(context.user.id, data.ticket));
