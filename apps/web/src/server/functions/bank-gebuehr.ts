import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "../middleware.ts";
import { allocatePaymentWithFee, zahlungMitGebuehrSchema } from "../modules/bank/index.ts";
import { mitVoranmeldungFrage } from "../modules/umsatzsteuer/index.ts";
import { voranmeldungenSchema } from "./schemas.ts";

/** Zahlung eines Zahlungsdienstleisters samt der Gebühr derselben Bewegung in einem Schritt zuordnen (#1417) */
export const allocatePaymentAndFee = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(zahlungMitGebuehrSchema.and(voranmeldungenSchema))
  .handler(({ data, context }) =>
    mitVoranmeldungFrage(data.voranmeldungen, async () => {
      await allocatePaymentWithFee(context.user.id, data);
      return { ok: true };
    }),
  );
