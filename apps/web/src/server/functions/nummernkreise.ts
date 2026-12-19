import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { contactNumbering, numbering, setNextNumber } from "../modules/rechnungen/index.ts";
import { authMiddleware } from "../middleware.ts";
import { today } from "../today.ts";
import { detailId } from "./schemas.ts";

/** Nummernkreise für Rechnungen und Angebote, heute: im Jahr oder durchlaufend */
export const getNumbering = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const date = today();
    const [invoice, quote] = await Promise.all([numbering(date, "rechnung"), numbering(date, "angebot")]);
    return { invoice, quote };
  });

/** Die Nummernkreise eines Kunden (#1426): je Art nur, wenn deren Zähler je Kunde läuft, sonst null */
export const getCustomerNumbering = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  // Wie die übrigen Loader der Kontaktseite: eine kaputte Kennung ist 404, nicht 500 (seiten.spec.ts, „kaputte Adresse“)
  .validator(({ contactId }: { contactId: string }) => ({ contactId: detailId(contactId) }))
  .handler(async ({ data }) => contactNumbering(today(), data.contactId));

export const saveNextNumber = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      kind: z.enum(["rechnung", "angebot"]).default("rechnung"),
      next: z.number().int().min(1).max(999_999),
      contactId: z.string().uuid().nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await setNextNumber(context.user.id, today(), data.next, data.kind, data.contactId ?? null);
    return { ok: true };
  });
