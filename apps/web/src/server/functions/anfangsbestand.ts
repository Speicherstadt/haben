import { inCents } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { entscheideAnfangsbestand } from "../modules/archiv/index.ts";
import { authMiddleware } from "../middleware.ts";

/** Stichtag der Übernahme offener Posten; geprüft wird er im Modul (takeoverCutoffIssue) */
const stichtagSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Anfangsbestand eines Bankkontos aus sevDesk bestätigen oder selbst festlegen (#472); Nachtrag, keine Buchung */
export const decideOpeningBalance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      bankAccountId: z.uuid(),
      stichtag: stichtagSchema,
      art: z.enum(["confirmed", "set"]),
      betrag: inCents(z.number().int()),
      gesehen: inCents(z.number().int()),
      notiz: z.string().max(500).nullish(),
    }),
  )
  .handler(async ({ data, context }) => {
    await entscheideAnfangsbestand(context.user.id, data);
  });
