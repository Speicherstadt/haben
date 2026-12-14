import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SEITEN_HOECHSTENS, SUCHE_HOECHSTENS } from "../../lib/belegseiten.ts";
import { readMiddleware } from "../middleware.ts";
import { belegFundstellen, belegSeitenAngaben, belegSeitentext, belegSuche } from "../modules/belege/index.ts";

/** Seitenzahl und Seitengrößen eines PDF-Belegs für die Vorschau (#2155), oder der Grund, warum es keine gibt */
export const getBelegSeiten = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    const angaben = await belegSeitenAngaben(context.user.id, data);
    if (!angaben) throw notFound();
    return angaben;
  });

/** Wörter einer Seite mit ihrer Lage, für die Textebene über dem Seitenbild; null, wenn sich die Seite nicht lesen lässt */
export const getBelegSeitentext = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ id: z.uuid(), seite: z.number().int().min(1).max(SEITEN_HOECHSTENS) }))
  .handler(({ data, context }) => belegSeitentext(context.user.id, data.id, data.seite));

/** Beleg und Suchtext; länger als SUCHE_HOECHSTENS (Grenze des Lesers) oder leer wird nicht gesucht */
export const sucheImBelegSchema = z.object({ id: z.uuid(), text: z.string().min(1).max(SUCHE_HOECHSTENS) });

/**
 * Wo ein Text im PDF-Beleg steht, für die Suche der Belegansicht; mit demselben Kontingent je Nutzer wie Seiten und
 * Text („ausgelastet“). Null: kein Beleg mit dieser ID, kein PDF oder nicht lesbar
 */
export const sucheImBeleg = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(sucheImBelegSchema)
  .handler(({ data, context }) => belegSuche(context.user.id, data.id, data.text));

/** Wo die Werte des Belegs in seinem PDF stehen (#2028); null ohne lesbares PDF */
export const getBelegFundstellen = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => belegFundstellen(context.user.id, data));
