import { createServerFn } from "@tanstack/react-start";
import { allocate, allocateSplit, allocateWithRest, allocationSchema, restSchema, splitSchema } from "../modules/bank/index.ts";
import { mitVoranmeldungFrage } from "../modules/umsatzsteuer/index.ts";
import { authMiddleware } from "../middleware.ts";
import { voranmeldungenSchema } from "./schemas.ts";

/* Einen Umsatz zuordnen, aufteilen oder mit Rest buchen; vor einer Buchung in eine abgegebene Voranmeldung fragt Haben (#4413) */

export const allocateTransaction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(allocationSchema.and(voranmeldungenSchema))
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocate(context.user.id, data);
      return { ok: true };
    }),
  );

export const splitTransaction = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(splitSchema.and(voranmeldungenSchema))
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocateSplit(context.user.id, data);
      return { ok: true };
    }),
  );

export const allocateTransactionWithRest = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(restSchema.and(voranmeldungenSchema))
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocateWithRest(context.user.id, data);
      return { ok: true };
    }),
  );
