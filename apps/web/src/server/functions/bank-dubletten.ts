import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "../middleware.ts";
import {
  decideDuplicate,
  duplicateDecisionSchema,
  manuelleDubletteSchema,
  manuelleDublettensucheSchema,
  manuelleDublettenOriginale,
  markiereManuelleDublette,
} from "../modules/bank/index.ts";

export const decideBankDuplicate = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(duplicateDecisionSchema)
  .handler(async ({ data, context }) => {
    await decideDuplicate(context.user.id, data);
    return { ok: true };
  });

export const sucheDublettenOriginale = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(manuelleDublettensucheSchema)
  .handler(({ data }) => manuelleDublettenOriginale(data));

export const markiereBankDublette = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(manuelleDubletteSchema)
  .handler(async ({ data, context }) => {
    await markiereManuelleDublette(context.user.id, data);
    return { ok: true };
  });
