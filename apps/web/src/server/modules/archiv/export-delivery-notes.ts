import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { csv, type CsvValue } from "./csv.ts";
import { safeName, uniquePath } from "./export-paths.ts";
import type { ArchiveFile } from "./export-zip.ts";

/** Festgeschriebene Lieferscheine des Jahres (#2479) als gespeichertes PDF, dazu eine Übersicht wie bei den Auftragsbestätigungen */
export async function* deliveryNoteFiles(year: number, problems: string[]): AsyncGenerator<ArchiveFile> {
  const table = schema.deliveryNotes;
  const notes = await db
    .select({ id: table.id, number: table.number, issueDate: table.issueDate, document: table.document })
    .from(table)
    .where(eq(table.numberYear, year))
    .orderBy(asc(table.issueDate), asc(table.numberCounter));
  if (!notes.length) return;

  const paths = new Set<string>();
  const rows: CsvValue[][] = [];
  const folder = "lieferscheine";
  for (const { id, number, issueDate, document } of notes) {
    const [file] = await db.select({ pdf: table.pdf }).from(table).where(eq(table.id, id));
    const path = file ? uniquePath(paths, `${folder}/${safeName(number, 60)}.pdf`) : "";
    if (file) yield { path, content: file.pdf, compress: false };
    else problems.push(`Lieferschein ${number}: PDF fehlt.`);
    rows.push([
      number,
      issueDate,
      document.deliveryDate,
      document.buyer.name,
      document.reference.number,
      file ? createHash("sha256").update(file.pdf).digest("hex") : null,
      path.slice(folder.length + 1),
      id,
    ]);
  }
  yield {
    path: `${folder}/${folder}.csv`,
    content: csv(["Nummer", "Datum", "Lieferdatum", "Kunde", "Auftragsbestätigung", "SHA-256 PDF", "Datei PDF", "ID"], rows),
    compress: true,
  };
}
