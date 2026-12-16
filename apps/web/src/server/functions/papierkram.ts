import { createServerFn } from "@tanstack/react-start";
import { UserError } from "../errors.ts";
import { authMiddleware } from "../middleware.ts";
import { MAX_PAPIERKRAM_EXPORT_SIZE, pkSummary, previewPapierkramExport, startPapierkramExportImport } from "../modules/archiv/index.ts";

/* Umzug aus Papierkram über den Jahres-ZIP-Export (Testlauf und Import). Status liefert getMigration in archive.ts. */

function papierkramExportFile(input: unknown): { file: File } {
  if (!(input instanceof FormData)) throw new UserError("FormData erwartet");
  const file = input.get("file");
  if (!(file instanceof File) || file.size === 0) throw new UserError("Keine Datei ausgewählt.");
  if (file.size > MAX_PAPIERKRAM_EXPORT_SIZE) throw new UserError("Die Datei ist größer als 100 MB.");
  return { file };
}

export const previewPapierkramExportImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(papierkramExportFile)
  .handler(async ({ data }) => pkSummary(previewPapierkramExport(new Uint8Array(await data.file.arrayBuffer()))));

export const importPapierkramExport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(papierkramExportFile)
  .handler(async ({ data, context }) => startPapierkramExportImport(context.user.id, new Uint8Array(await data.file.arrayBuffer()), data.file.name));
