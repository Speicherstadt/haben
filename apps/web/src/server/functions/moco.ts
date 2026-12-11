import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import {
  cancelMocoImport as cancelMoco,
  importMocoTimes,
  previewMocoTimes,
  removeMocoKey,
  saveMocoKey,
  startMocoImport as startMoco,
} from "../modules/archiv/index.ts";

/* Umzug aus MOCO: Zugang und Abruf. Status und Übersicht liefern getMigration in archive.ts und getImportStatus in umzug-status.ts. */

export const saveMocoLogin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      domain: z.string().trim().min(1, "Subdomain fehlt.").max(200),
      apiKey: z.string().trim().min(1, "API-Schlüssel fehlt.").max(200),
    }),
  )
  .handler(async ({ data, context }) => saveMocoKey(context.user.id, data));

export const removeMocoLogin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await removeMocoKey(context.user.id);
    return { ok: true };
  });

export const startMocoImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => ({ id: await startMoco(context.user.id) }));

export const cancelMocoImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => ({ cancelled: cancelMoco(data.id) }));

/** Offene Zeiten aus MOCO: Vorschau ohne Speichern */
export const previewMocoTimesFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async () => previewMocoTimes());

/** Offene Zeiten aus MOCO als Zeiteinträge anlegen oder aktualisieren */
export const importMocoTimesFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => importMocoTimes(context.user.id));
