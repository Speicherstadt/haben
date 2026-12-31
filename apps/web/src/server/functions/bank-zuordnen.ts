import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  allocate,
  allocateDirectDebitBatch,
  allocateDirectDebitReturn,
  allocateSplit,
  allocateWithRest,
  allocationSchema,
  restSchema,
  splitSchema,
} from "../modules/bank/index.ts";
import { gbrPartnerNumberSchema } from "../modules/stammdaten/index.ts";
import { mitVoranmeldungFrage } from "../modules/umsatzsteuer/index.ts";
import { authMiddleware } from "../middleware.ts";
import { voranmeldungenSchema } from "./schemas.ts";

/* Einen Umsatz zuordnen, aufteilen, mit Rest buchen oder als Lastschrift verteilen; vor einer Buchung in eine abgegebene Voranmeldung fragt Haben (#4413) */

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

const lastschriftSchema = z.object({ transactionId: z.uuid(), partnerNumber: gbrPartnerNumberSchema.optional() }).and(voranmeldungenSchema);

/** Sammelgutschrift einer Lastschriftdatei auf ihre Rechnungen aufteilen (#445) */
export const allocateDirectDebitBatchFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(lastschriftSchema)
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocateDirectDebitBatch(context.user.id, data.transactionId, data.partnerNumber);
      return { ok: true };
    }),
  );

/** Rücklastschrift ihrer Lastschrift zuordnen, Entgelt als Bankgebühr (#445) */
export const allocateDirectDebitReturnFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(lastschriftSchema)
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocateDirectDebitReturn(context.user.id, data.transactionId, data.partnerNumber);
      return { ok: true };
    }),
  );
