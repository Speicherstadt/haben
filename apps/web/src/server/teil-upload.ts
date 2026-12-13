import { createHash, randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { TEIL_GROESSE, verweisId } from "../lib/teil-upload-transfer.ts";
import { env } from "./env.ts";
import { clientError, reportInternalError, UserError } from "./errors.ts";

/*
 * Ablage der Uploads in Teilen (lib/teil-upload.ts): je Upload ein Ordner unter DOCUMENTS_DIR/teil-uploads mit meta.json
 * und den bisher angekommenen Bytes. Fertige Uploads entfernt die Middleware, sobald die Server Function durch ist;
 * abgebrochene räumt der Scheduler nach TEIL_UPLOAD_FRIST weg.
 */

/** Halbe Uploads, an die so lange kein Teil mehr kam, räumt der Scheduler weg */
export const TEIL_UPLOAD_FRIST = 24 * 60 * 60 * 1000;

/** Größte Datei, die eine Server Function annimmt (BuchhaltungsButler-Export); die genaue Grenze prüft jede Funktion selbst */
const MAX_DATEI = 500 * 1024 * 1024;

const wurzel = () => join(resolve(env().DOCUMENTS_DIR), "teil-uploads");

const beginnSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.string().max(255),
  size: z.number().int().min(0).max(MAX_DATEI, "Die Datei ist größer als 500 MB."),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const metaSchema = beginnSchema.extend({ userId: z.string() });
type Meta = z.infer<typeof metaSchema>;

/** Legt einen Upload an und gibt seine ID zurück; die Teile folgen mit `teilAnhaengen` */
export async function uploadBeginnen(userId: string, eingabe: unknown): Promise<string> {
  const datei = beginnSchema.safeParse(eingabe);
  if (!datei.success) throw new UserError(datei.error.issues[0]?.message ?? "Ungültige Angaben zur Datei.");
  const id = randomUUID();
  const ordner = join(wurzel(), id);
  await mkdir(ordner, { recursive: true });
  await writeFile(join(ordner, "daten"), new Uint8Array());
  await writeFile(join(ordner, "meta.json"), JSON.stringify({ ...datei.data, userId } satisfies Meta));
  return id;
}

/** Der Upload des Kontos; einen fremden behandelt es wie einen unbekannten */
async function uploadLesen(userId: string, id: unknown): Promise<Meta & { id: string }> {
  const gueltig = z.uuid().safeParse(id);
  const meta = gueltig.success
    ? await readFile(join(wurzel(), gueltig.data, "meta.json"), "utf8").then(
        (text) => metaSchema.parse(JSON.parse(text)),
        () => null,
      )
    : null;
  if (!meta || meta.userId !== userId || !gueltig.success) throw new UserError("Upload nicht gefunden oder abgelaufen. Bitte die Datei erneut hochladen.");
  return { ...meta, id: gueltig.data };
}

/** Teile, die gerade geschrieben werden: Zwei Teile desselben Uploads zugleich könnten sich sonst überschreiben */
const inArbeit = new Set<string>();

/**
 * Hängt einen Teil an. Er muss genau dort anschließen, wo der Upload steht, und zum mitgeschickten SHA-256 passen; so
 * fällt ein doppelt oder verfälscht angekommener Teil auf, statt die Datei unbemerkt zu verderben.
 */
export async function teilAnhaengen(userId: string, id: unknown, teil: { offset: number; bytes: Uint8Array; sha256: string | null }): Promise<void> {
  const upload = await uploadLesen(userId, id);
  if (inArbeit.has(upload.id)) throw new UserError("Für diesen Upload kommt gerade schon ein Teil an.");
  inArbeit.add(upload.id);
  try {
    const pfad = join(wurzel(), upload.id, "daten");
    const bisher = (await stat(pfad)).size;
    if (teil.offset !== bisher) throw new UserError(`Der Teil schließt nicht an: Der Upload steht bei Byte ${bisher}.`);
    if (teil.bytes.byteLength === 0 || teil.bytes.byteLength > TEIL_GROESSE || bisher + teil.bytes.byteLength > upload.size)
      throw new UserError("Der Teil passt nicht zur angekündigten Größe der Datei.");
    if (createHash("sha256").update(teil.bytes).digest("hex") !== teil.sha256) throw new UserError("Der Teil kam verändert an (Prüfsumme passt nicht).");
    await appendFile(pfad, teil.bytes);
  } finally {
    inArbeit.delete(upload.id);
  }
}

/**
 * Setzt in `form` für jeden Verweis auf einen Upload die fertige Datei ein, unter demselben Namen und an derselben
 * Stelle, und gibt die IDs zurück. Fehler gehen als Meldung für den Browser hinaus: Die Middleware läuft vor `authMiddleware`,
 * die sonst übersetzt (middleware.ts).
 */
export async function verweiseAufloesen(userId: string, form: FormData): Promise<string[]> {
  const eintraege = [...form.entries()];
  const ids: string[] = [];
  const neu: [string, FormDataEntryValue][] = [];
  try {
    for (const [name, wert] of eintraege) {
      const id = verweisId(wert);
      if (id === null) {
        neu.push([name, wert]);
        continue;
      }
      const upload = await uploadLesen(userId, id);
      const datei = await openAsBlob(join(wurzel(), upload.id, "daten"));
      if (datei.size !== upload.size) throw new UserError(`${upload.name}: nicht vollständig angekommen. Bitte erneut hochladen.`);
      const hash = createHash("sha256");
      for await (const teil of datei.stream()) hash.update(teil);
      if (hash.digest("hex") !== upload.sha256) throw new UserError(`${upload.name}: Prüfsumme der Datei passt nicht. Bitte erneut hochladen.`);
      // Dateibasiert lassen: Die Fachfunktion prüft erst ihre Grenzen und liest dann nur die benötigten Dateien.
      neu.push([name, new File([datei], upload.name, { type: upload.type })]);
      ids.push(upload.id);
    }
  } catch (error) {
    throw clientError(error instanceof UserError ? error.message : reportInternalError("Upload in Teilen einsetzen", error));
  }
  for (const name of new Set(eintraege.map(([name]) => name))) form.delete(name);
  for (const [name, wert] of neu) form.append(name, wert);
  return ids;
}

export async function uploadsEntfernen(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => rm(join(wurzel(), id), { recursive: true, force: true })));
}

/** Entfernt Uploads, an die seit TEIL_UPLOAD_FRIST kein Teil mehr kam; gibt ihre Zahl zurück */
export async function abgelaufeneUploadsEntfernen(jetzt = Date.now()): Promise<number> {
  const eintraege = await readdir(wurzel()).catch(() => []);
  const pfade = eintraege.map((name) => join(wurzel(), name));
  // Zuletzt geschrieben hat der letzte Teil; fehlt die Datei (Absturz beim Anlegen), zählt der Ordner
  const zuletzt = await Promise.all(pfade.map((pfad) => stat(join(pfad, "daten")).catch(() => stat(pfad))));
  const abgelaufen = pfade.filter((_, i) => jetzt - zuletzt[i]!.mtimeMs >= TEIL_UPLOAD_FRIST);
  await Promise.all(abgelaufen.map((pfad) => rm(pfad, { recursive: true, force: true })));
  return abgelaufen.length;
}
