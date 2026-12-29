import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { addLoanFile, deleteLoanFile, updateLoanFile } from "../modules/bank/index.ts";
import { unterlageSchema } from "../modules/unterlagen/index.ts";
import { unterlageAusFormular } from "./unterlage-formular.ts";

/** Unterlagen am Darlehen (#325), nur für den Inhaber; die Liste kommt mit getLoan, die Datei von /api/darlehen-unterlage/$id */
export const uploadLoanFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => unterlageAusFormular(data, "loanId", "Darlehen fehlt."))
  .handler(async ({ data: { id, file, input }, context }) => {
    await addLoanFile(context.user.id, id, input, { bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name });
    return { ok: true };
  });

export const saveLoanFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), input: unterlageSchema }))
  .handler(async ({ data, context }) => ({ found: await updateLoanFile(context.user.id, data.id, data.input) }));

export const deleteLoanFileFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => ({ found: await deleteLoanFile(context.user.id, data.id) }));
