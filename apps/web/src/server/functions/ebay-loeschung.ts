import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { ebayLoeschmeldungen, waehleEbayEmpfangsverbindung } from "../modules/zahlungsdienstleister/index.ts";

export const getEbayLoeschmeldungen = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() => ebayLoeschmeldungen());

export const saveEbayEmpfangsverbindung = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await waehleEbayEmpfangsverbindung(context.user.id, data);
    return { ok: true };
  });
