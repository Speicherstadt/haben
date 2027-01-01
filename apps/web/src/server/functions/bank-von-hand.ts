import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { fundstelleSchema, fundstelleSetzen, umsatzEintragen, umsatzEintragenSchema, umsatzStornieren } from "../modules/bank/index.ts";
import { mitVoranmeldungFrage } from "../modules/umsatzsteuer/index.ts";
import { voranmeldungenSchema } from "./schemas.ts";

/* Umsätze von Hand (#1867): eintragen, stornieren und die Fundstelle auf dem Kontoauszug nachtragen */

export const umsatzEintragenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(umsatzEintragenSchema.and(voranmeldungenSchema))
  // Mit Ziel bucht der Eintrag die Zahlung; vor einer abgegebenen Voranmeldung fragt Haben (#4413)
  .handler(({ data, context }) => mitVoranmeldungFrage(data.voranmeldungen, () => umsatzEintragen(context.user.id, data)));

export const umsatzStornierenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ transactionId: z.uuid() }))
  .handler(({ data, context }) => umsatzStornieren(context.user.id, data.transactionId));

export const fundstelleSetzenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(fundstelleSchema)
  .handler(async ({ data, context }) => {
    await fundstelleSetzen(context.user.id, data);
    return { ok: true };
  });
