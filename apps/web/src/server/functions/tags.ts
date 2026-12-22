import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { deleteTag, listTags, mergeTags, renameTag } from "../modules/tags/index.ts";

/** Alle Tags mit der Zahl ihrer Zuordnungen (Einstellungen › Stammdaten, Auswahl im Formular); wie die Kontakte nur für die Inhaberin */
export const getTags = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() => listTags());

export const renameTagFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), name: z.string().max(200) }))
  .handler(async ({ data, context }) => {
    await renameTag(context.user.id, data.id, data.name);
    return { ok: true };
  });

export const mergeTagsFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ from: z.uuid(), into: z.uuid() }))
  .handler(async ({ data, context }) => {
    await mergeTags(context.user.id, data.from, data.into);
    return { ok: true };
  });

export const deleteTagFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => ({ removed: await deleteTag(context.user.id, data.id) }));
