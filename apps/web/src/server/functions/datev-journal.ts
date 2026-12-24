import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { archivJournalBuchen, archivJournalVorschau, journalFaelleSchema } from "../modules/datenimport/index.ts";

const auswahlSchema = z.object({ jahre: z.array(z.number().int().min(1900).max(2200)).min(1).max(20), faelle: journalFaelleSchema });

/** Bucht probeweise und rollt zurück; geschrieben wird nichts */
export const previewDatevJournal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(auswahlSchema)
  .handler(async ({ data, context }) => archivJournalVorschau(context.user.id, data.jahre, data.faelle));

export const bookDatevJournal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(auswahlSchema.extend({ pruefwert: z.string().max(200) }))
  .handler(async ({ data: { jahre, faelle, pruefwert }, context }) => archivJournalBuchen(context.user.id, jahre, { faelle, pruefwert }));
