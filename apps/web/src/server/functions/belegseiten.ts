import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ARCHIV_SEITENQUELLEN, SEITEN_HOECHSTENS } from "../../lib/belegseiten.ts";
import { readMiddleware } from "../middleware.ts";
import { belegFundstellen, belegSeitenAngaben, belegSeitentext } from "../modules/belege/index.ts";

const datei = z.object({ id: z.uuid(), archiv: z.enum(ARCHIV_SEITENQUELLEN).optional() });

/** Seitenzahl und Seitengrößen eines PDF-Belegs für die Vorschau (#2155), oder der Grund, warum es keine gibt */
export const getBelegSeiten = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(datei)
  .handler(async ({ data, context }) => {
    const archiv = data.archiv ? { quelle: data.archiv, rolle: context.user.role } : undefined;
    const angaben = await belegSeitenAngaben(context.user.id, data.id, archiv);
    if (!angaben) throw notFound();
    return angaben;
  });

/** Wörter einer Seite mit ihrer Lage, für die Textebene über dem Seitenbild; null, wenn sich die Seite nicht lesen lässt */
export const getBelegSeitentext = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(datei.extend({ seite: z.number().int().min(1).max(SEITEN_HOECHSTENS) }))
  .handler(({ data, context }) => {
    const archiv = data.archiv ? { quelle: data.archiv, rolle: context.user.role } : undefined;
    return belegSeitentext(context.user.id, data.id, data.seite, archiv);
  });

/** Wo die Werte des Belegs in seinem PDF stehen (#2028); null ohne lesbares PDF */
export const getBelegFundstellen = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(({ data, context }) => belegFundstellen(context.user.id, data));
