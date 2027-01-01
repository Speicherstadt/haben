import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { dauerfristNichtAnbieten } from "../modules/umsatzsteuer/index.ts";

/** „Nicht mehr vorschlagen“ am Hinweis auf die Dauerfristverlängerung (#4345), für diese Abgabeart */
export const dismissDauerfristHinweis = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ frequency: z.enum(["monatlich", "vierteljaehrlich"]) }))
  .handler(async ({ data, context }) => {
    await dauerfristNichtAnbieten(context.user.id, data.frequency);
    return { ok: true };
  });
