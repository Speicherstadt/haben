import { BUCHUNGSREGEL_FELDER, BUCHUNGSREGEL_OPERATOREN, inBasisPoints } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import {
  buchungsregelnUebersicht,
  dupliziereBuchungsregel,
  loescheBuchungsregel,
  setzeBuchungsregelAktiv,
  sortiereBuchungsregeln,
  speichereBuchungsregel,
} from "../modules/bank/index.ts";

/** Eigene Buchungsregeln für Zahlungen (#4497): Liste, Anlegen, Ändern, Aktivieren, Löschen, Sortieren */

const bedingungSchema = z.object({
  feld: z.enum(BUCHUNGSREGEL_FELDER),
  operator: z.enum(BUCHUNGSREGEL_OPERATOREN),
  text: z.string().max(200).optional(),
  betrag: z.number().int().safe().optional(),
});

const regelSchema = z.object({
  id: z.uuid().optional(),
  aktiv: z.boolean(),
  alleBedingungen: z.boolean(),
  alleKonten: z.boolean(),
  kontoIds: z.array(z.uuid()).max(200),
  bedingungen: z.array(bedingungSchema).min(1).max(20),
  kategorie: z.string().max(80),
  steuersatz: inBasisPoints(z.number().int().min(0).max(1900)),
  ownAccountId: z.uuid().nullish(),
});

export const getBuchungsregeln = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .handler(() => buchungsregelnUebersicht());

export const saveBuchungsregelFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(regelSchema)
  .handler(async ({ data, context }) => ({ id: await speichereBuchungsregel(context.user.id, data) }));

export const dupliziereBuchungsregelFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => ({ id: await dupliziereBuchungsregel(context.user.id, data.id) }));

export const setBuchungsregelAktivFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), aktiv: z.boolean() }))
  .handler(async ({ data, context }) => {
    await setzeBuchungsregelAktiv(context.user.id, data.id, data.aktiv);
    return { ok: true };
  });

export const deleteBuchungsregelFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    await loescheBuchungsregel(context.user.id, data.id);
    return { ok: true };
  });

export const sortiereBuchungsregelnFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ ids: z.array(z.uuid()).max(200) }))
  .handler(async ({ data, context }) => {
    await sortiereBuchungsregeln(context.user.id, data.ids);
    return { ok: true };
  });
