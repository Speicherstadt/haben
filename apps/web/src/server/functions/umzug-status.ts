import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { latestFastbillImport, latestImport, latestMocoImport, latestSevdeskImport } from "../modules/archiv/index.ts";

/* Fortschritt des laufenden Abrufs je Quelle mit API, für das Nachfragen der Umzugsseite alle zwei Sekunden */

/** Letzter Abruf je Quelle mit API */
const LATEST_IMPORT = { lexoffice: latestImport, sevdesk: latestSevdeskImport, fastbill: latestFastbillImport, moco: latestMocoImport } as const;

export const getImportStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ source: z.enum(["lexoffice", "sevdesk", "fastbill", "moco"]) }))
  .handler(async ({ data }) => LATEST_IMPORT[data.source]());
