import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SEITEN_HOECHSTENS, SUCHTEXT_HOECHSTENS } from "../../lib/belegseiten.ts";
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

/** Wo ein Text im PDF-Beleg steht, für die Suche der Seitenansicht; null, wenn sich das PDF nicht lesen lässt */
export const sucheImBeleg = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ id: z.uuid(), text: z.string().min(1).max(SUCHTEXT_HOECHSTENS) }))
  .handler(({ data, context }) => belegSuche(context.user.id, data.id, data.text));

/** Wo die Werte des Belegs in seinem PDF stehen (#2028); null ohne lesbares PDF */
export const getBelegFundstellen = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => belegFundstellen(context.user.id, data));
