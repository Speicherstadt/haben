import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { feststellungCsv } from "../modules/archiv/index.ts";
import { assignGbrPartner, gbrAssignmentSchema, gbrCapitalOpeningsSchema, saveGbrCapitalOpenings } from "../modules/jahreserklaerung/index.ts";
import { gbrPartnerSchema, gbrSharesSchema, saveGbrPartner, saveGbrShares } from "../modules/stammdaten/index.ts";
import { yearSchema } from "./schemas.ts";

export const saveGbrPartnerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(gbrPartnerSchema)
  .handler(({ context, data }) => saveGbrPartner(context.user.id, data));

export const saveGbrSharesFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, shares: gbrSharesSchema }))
  .handler(({ context, data }) => saveGbrShares(context.user.id, data.year, data.shares));

export const saveGbrCapitalOpeningsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, openings: gbrCapitalOpeningsSchema }))
  .handler(({ context, data }) => saveGbrCapitalOpenings(context.user.id, data.year, data.openings));

export const assignGbrPartnerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(gbrAssignmentSchema)
  .handler(({ context, data }) => assignGbrPartner(context.user.id, data));

export const getGbrReportCsv = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    const { filename, bytes } = await feststellungCsv(year);
    return { filename, base64: Buffer.from(bytes).toString("base64") };
  });
