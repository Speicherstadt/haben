import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { removeFiles } from "../../datei-entfernen.ts";
import { gepruefteDateiAblegen, type HochgeladeneDatei, pdfOderBildPruefen } from "../../datei-pruefen.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";

/**
 * Unterlagen am Kontakt (#4066) und am Darlehen (#325): Vertrag, AVV, Tilgungsplan und was sonst zu keinem Beleg gehört.
 * Bezeichnung und Datum sind änderbar, die Datei bleibt, wie sie hochgeladen wurde; jede Änderung steht im Audit-Log. Nur
 * für den Inhaber: Seite und Datei sind für die Steuerberatung zu, im Änderungsprotokoll des Jahresarchivs fehlen
 * Bezeichnung, Dateiname, Größe und Prüfsumme (archiv/export-audit.ts). Haben prüft keine Aufbewahrungsfrist, die Seite
 * weist beim Löschen darauf hin. stammdaten und bank geben ihre Tabelle und ihre Sperre herein.
 */

export const unterlageSchema = z.object({
  label: z.string().trim().min(1, "Bezeichnung fehlt").max(200, "Bezeichnung ist zu lang, höchstens 200 Zeichen"),
  date: z.iso.date("Datum fehlt oder gibt es nicht"),
});
export type UnterlageEingabe = z.infer<typeof unterlageSchema>;

export interface Unterlage {
  id: string;
  label: string;
  date: string;
  filename: string;
  size: number;
}

interface Ablage {
  tabelle: typeof schema.contactFiles | typeof schema.loanFiles;
  /** Spalte mit dem Kontakt bzw. Darlehen */
  spalte: "contactId" | "loanId";
  /** Für die Meldung „Diese Datei liegt schon …“ */
  ort: "am Kontakt" | "am Darlehen";
  fehler: (meldung: string) => Error;
  /** Sperrt den Kontakt bzw. das Darlehen gegen ein gleichzeitiges Hochladen und Löschen; wirft, wenn es ihn nicht gibt */
  sperren: (tx: Tx, besitzerId: string) => Promise<void>;
}

/** Ablegen, Lesen, Ändern und Löschen der Unterlagen einer Tabelle */
export function unterlagen({ tabelle: f, spalte, ort, fehler, sperren }: Ablage) {
  const besitzer = spalte === "contactId" ? schema.contactFiles.contactId : schema.loanFiles.loanId;

  /** Die mit dem jüngsten Datum zuerst */
  async function list(besitzerId: string): Promise<Unterlage[]> {
    return db
      .select({ id: f.id, label: f.label, date: f.date, filename: f.filename, size: f.size })
      .from(f)
      .where(eq(besitzer, besitzerId))
      .orderBy(desc(f.date), desc(f.createdAt), desc(f.id));
  }

  async function load(id: string): Promise<{ bytes: Uint8Array; filename: string; mimeType: string } | null> {
    const [file] = await db.select({ filename: f.filename, mimeType: f.mimeType, sha256: f.sha256 }).from(f).where(eq(f.id, id));
    return file ? { bytes: await loadFile(file.sha256), filename: file.filename, mimeType: file.mimeType } : null;
  }

  async function add(actor: string, besitzerId: string, input: UnterlageEingabe, file: HochgeladeneDatei): Promise<string> {
    const values = unterlageSchema.parse(input);
    const checked = pdfOderBildPruefen(file, { art: "Unterlage", typen: ["pdf", "jpeg", "png", "webp", "heic"], fehler });
    return withActor(actor, async (tx) => {
      await sperren(tx, besitzerId);
      const [same] = await tx
        .select({ label: f.label })
        .from(f)
        .where(and(eq(besitzer, besitzerId), eq(f.sha256, checked.sha256)));
      if (same) throw fehler(`Diese Datei liegt schon ${ort}, als „${same.label}“.`);
      const stored = await gepruefteDateiAblegen(tx, file, checked);
      const [created] = await tx
        .insert(f)
        .values({ [spalte]: besitzerId, ...values, ...stored, createdBy: actor })
        .returning({ id: f.id });
      return created!.id;
    });
  }

  /** Neue Bezeichnung oder neues Datum; Unverändertes zählt nicht als Änderung. false = gibt es nicht mehr, etwa in einem anderen Tab gelöscht */
  async function update(actor: string, id: string, input: UnterlageEingabe): Promise<boolean> {
    const values = unterlageSchema.parse(input);
    return withActor(actor, async (tx) => {
      const [file] = await tx.select({ label: f.label, date: f.date }).from(f).where(eq(f.id, id)).for("update");
      if (!file) return false;
      if (file.label !== values.label || file.date !== values.date) await tx.update(f).set(values).where(eq(f.id, id));
      return true;
    });
  }

  /** Löscht eine Unterlage; die Datei geht mit, solange sie sonst niemand nutzt. Bezeichnung und Dateiname bleiben im Audit-Log. false = gab es nicht mehr */
  async function remove(actor: string, id: string): Promise<boolean> {
    const [deleted] = await withActor(actor, (tx) => tx.delete(f).where(eq(f.id, id)).returning({ sha256: f.sha256 }));
    if (!deleted) return false;
    await removeFiles([deleted.sha256]);
    return true;
  }

  return { list, load, add, update, remove };
}
