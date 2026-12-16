import { embedsInPdf, logoFormat, type Logo } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { PdfError } from "@speicherstadt/pdf";
import { createHash } from "node:crypto";
import { mitPdf } from "../../pdf-leser.ts";
import { seitenAlsPng } from "../../pdf-png.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";

/** Briefpapier hinter den Belegen: ein Bild, das jedes neu erzeugte PDF einbettet, deshalb enger begrenzt als ein Anhang */

export class BackgroundError extends UserError {}

const BACKGROUND_DPI = 200;

export const MAX_BACKGROUND_BYTES = 2 * 1024 * 1024;

export async function loadBackground(q: Db | Tx = db): Promise<Logo | undefined> {
  const table = schema.letterheadBackground;
  const [row] = await q.select({ background: table.background, format: table.format }).from(table);
  return row ? { data: new Uint8Array(row.background), format: row.format } : undefined;
}

export async function backgroundInfo(): Promise<{ format: "png" | "jpg"; sha256: string; createdAt: Date } | null> {
  const table = schema.letterheadBackground;
  const [row] = await db.select({ format: table.format, sha256: table.sha256, createdAt: table.createdAt }).from(table);
  return row ?? null;
}

const isPdf = (data: Uint8Array): boolean => data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46;

/** Typst kann in PDF/A-3b kein PDF direkt einbetten. Die erste Seite wird zum PNG für Bildschirm und Druck. */
async function firstPageImage(pdf: Uint8Array): Promise<Uint8Array> {
  try {
    const { pages } = await mitPdf(pdf, 30_000, (reader, source, signal) => seitenAlsPng(reader, source, 1, { dpi: BACKGROUND_DPI }, signal));
    return pages[0]!;
  } catch (error) {
    if (error instanceof PdfError && error.code === "too-large")
      throw new BackgroundError(`Die PDF-Seite ist für ${BACKGROUND_DPI} dpi zu groß. Bitte ein kleineres Seitenformat wählen.`);
    if (error instanceof PdfError && error.code === "busy") throw new BackgroundError("Der PDF-Leser ist ausgelastet. Bitte später erneut versuchen.");
    throw new BackgroundError("Das PDF lässt sich nicht lesen. Bitte als PNG oder JPEG hochladen.");
  }
}

export async function saveBackground(actor: string, upload: Uint8Array): Promise<void> {
  if (upload.length === 0) throw new BackgroundError("Die Datei ist leer.");
  if (upload.length > MAX_BACKGROUND_BYTES) throw new BackgroundError("Das Briefpapier darf höchstens 2 MB groß sein.");
  const data = isPdf(upload) ? await firstPageImage(upload) : upload;
  if (data.length > MAX_BACKGROUND_BYTES)
    throw new BackgroundError("Das Briefpapier darf höchstens 2 MB groß sein. Als Bild wird dieses PDF größer; bitte ein kleineres hochladen.");
  await withActor(actor, (tx) => putBackground(tx, data));
}

/** Briefpapier als Bild (PNG oder JPEG) in der Transaktion des Aufrufers; ein PDF wandelt saveBackground vorher um */
export async function putBackground(tx: Tx, data: Uint8Array): Promise<void> {
  if (data.length === 0) throw new BackgroundError("Die Datei ist leer.");
  if (data.length > MAX_BACKGROUND_BYTES) throw new BackgroundError("Das Briefpapier darf höchstens 2 MB groß sein.");
  const format = logoFormat(data);
  if (!format) throw new BackgroundError("Als Briefpapier gehen PNG, JPEG und PDF.");
  if (!embedsInPdf({ data, format }))
    throw new BackgroundError("Das Bild lässt sich nicht in ein PDF einbetten. Die Datei ist beschädigt oder im Farbraum CMYK; bitte als RGB speichern.");
  const values = { background: Buffer.from(data), format, sha256: createHash("sha256").update(data).digest("hex"), createdAt: new Date() };
  await tx
    .insert(schema.letterheadBackground)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: schema.letterheadBackground.id, set: values });
}

export async function removeBackground(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.letterheadBackground).where(eq(schema.letterheadBackground.id, 1)));
}
