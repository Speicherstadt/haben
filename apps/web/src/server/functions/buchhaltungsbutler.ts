import { REVERSE_CHARGE_IN, type ReverseChargeIn } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { geprueft, UserError } from "../errors.ts";
import { authMiddleware } from "../middleware.ts";
import { bbSummary, MAX_BB_EXPORT_SIZE, previewBbExport, startBuchhaltungsbutlerImport } from "../modules/archiv/index.ts";
import { bhbImportMitJournal, bhbJournalVorschau } from "../modules/datenimport/index.ts";
import { type FormDatei, formDateien, readOneByOne } from "../teil-upload.ts";

const faelleSchema = z.record(z.string().max(200), z.enum(Object.keys(REVERSE_CHARGE_IN) as ReverseChargeIn[]));

/** Was im Formular neben den Dateien steht: Fälle des § 13b je Buchung und, beim Buchen, der Prüfwert der bestätigten Vorschau */
const journalSchema = z.object({ faelle: faelleSchema, pruefwert: z.string().max(200).nullable() });

function bbFiles(input: unknown): { files: FormDatei[]; journal: z.output<typeof journalSchema> | null } {
  if (!(input instanceof FormData)) throw new UserError("FormData erwartet");
  const files = formDateien(input, "files");
  if (files.length === 0) throw new UserError("Keine Datei ausgewählt.");
  if (files.length > 3) throw new UserError("Höchstens datenexport.zip, BB_Buchungsstapel.csv und EXTF_Buchungsstapel.csv auswählen.");
  if (files.some((f) => f.size > MAX_BB_EXPORT_SIZE)) throw new UserError("Eine Datei ist größer als 500 MB.");
  const journal = input.get("journal");
  return { files, journal: typeof journal === "string" ? geprueft(journalSchema, jsonOderNull(journal), "Journal") : null };
}

function jsonOderNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const previewBuchhaltungsbutlerImport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bbFiles)
  .handler(async ({ data }) => bbSummary(await previewBbExport(await readOneByOne(data.files))));

/** Bucht probeweise und rollt zurück; geschrieben wird nichts */
export const previewBuchhaltungsbutlerJournal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bbFiles)
  .handler(async ({ data, context }) => bhbJournalVorschau(context.user.id, await readOneByOne(data.files), data.journal?.faelle ?? {}));

export const importBuchhaltungsbutler = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(bbFiles)
  .handler(async ({ data, context }) => {
    const parts = await readOneByOne(data.files);
    if (!data.journal) return { ...(await startBuchhaltungsbutlerImport(context.user.id, parts)), journal: null };
    const { faelle, pruefwert } = data.journal;
    if (!pruefwert) throw new UserError("Bitte zuerst die Zahlen der Vorschau prüfen.");
    return bhbImportMitJournal(context.user.id, parts, { faelle, pruefwert });
  });
