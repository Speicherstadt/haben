import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { addContactFile, deleteContactFile, listContactFiles, updateContactFile } from "../modules/stammdaten/index.ts";
import { unterlageSchema } from "../modules/unterlagen/index.ts";
import { detailId } from "./schemas.ts";
import { unterlageAusFormular } from "./unterlage-formular.ts";

/** Unterlagen am Kontakt (#4066), nur für den Inhaber; die Datei selbst liefert /api/unterlage/$id */
// Lädt neben getContactDetail auf der Kontaktseite: Eine kaputte Adresse muss auch hier „nicht gefunden“ sein (wie getMandates)
export const getContactFiles = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => ({ files: await listContactFiles(data) }));

export const uploadContactFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => unterlageAusFormular(data, "contactId", "Kontakt fehlt."))
  .handler(async ({ data: { id, file, input }, context }) => {
    await addContactFile(context.user.id, id, input, { bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name });
    return { ok: true };
  });

export const saveContactFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), input: unterlageSchema }))
  .handler(async ({ data, context }) => ({ found: await updateContactFile(context.user.id, data.id, data.input) }));

export const deleteContactFileFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => ({ found: await deleteContactFile(context.user.id, data.id) }));
