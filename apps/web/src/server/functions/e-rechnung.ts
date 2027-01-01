import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware, readMiddleware, verkaufLesenMiddleware } from "../middleware.ts";
import { archivERechnung } from "../modules/archiv/index.ts";
import { belegERechnung } from "../modules/belege/index.ts";
import { rechnungERechnung } from "../modules/rechnungen/index.ts";

/** Die E-Rechnung eines Belegs zum Anzeigen (#3902) */
export const getBelegERechnung = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(async ({ data }) => {
    const ergebnis = await belegERechnung(data);
    if (!ergebnis) throw notFound();
    return ergebnis;
  });

/** Die E-Rechnung einer übernommenen Rechnung. „vertrieb“ bekommt keine: Ihr XML lädt diese Rolle auch nicht herunter */
export const getRechnungERechnung = createServerFn({ method: "GET" })
  .middleware([verkaufLesenMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => (context.user.role === "vertrieb" ? { art: "keine" as const } : rechnungERechnung(data)));

/** Die E-Rechnung in der Datei eines Altbelegs; das Archiv gehört dem Inhaber */
export const getArchivERechnung = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data }) => archivERechnung(data));
