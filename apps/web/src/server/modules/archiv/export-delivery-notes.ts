import { createHash } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { csv, type CsvValue } from "./csv.ts";
import { safeName, uniquePath } from "./export-paths.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { generatedPdf } from "../../erzeugtes-pdf.ts";

/**
 * Festgeschriebene Lieferscheine des Jahres (#2479) als gespeichertes PDF, dazu eine Übersicht wie bei den
 * Auftragsbestätigungen. Storno und Ersatz stehen als Spalten daneben (#2711).
 */
export async function* deliveryNoteFiles(year: number, problems: string[]): AsyncGenerator<ArchiveFile> {
  const table = schema.deliveryNotes;
  const notes = await db
    .select({ id: table.id, number: table.number, issueDate: table.issueDate, document: table.document })
    .from(table)
    .where(eq(table.numberYear, year))
    .orderBy(asc(table.issueDate), asc(table.numberCounter));
  if (!notes.length) return;

  const ids = notes.map((note) => note.id);
  const [stornos, ersatz] = await Promise.all([
    db
      .select({ deliveryNoteId: schema.deliveryNoteCancellations.deliveryNoteId, date: schema.deliveryNoteCancellations.date })
      .from(schema.deliveryNoteCancellations)
      .where(inArray(schema.deliveryNoteCancellations.deliveryNoteId, ids)),
    db.select({ replacesId: table.replacesId, number: table.number }).from(table).where(inArray(table.replacesId, ids)),
  ]);
  const stornoAm = new Map(stornos.map((row) => [row.deliveryNoteId, row.date]));
  const ersetztDurch = new Map(ersatz.map((row) => [row.replacesId!, row.number]));

  const paths = new Set<string>();
  const rows: CsvValue[][] = [];
  const folder = "lieferscheine";
  for (const { id, number, issueDate, document } of notes) {
    const [row] = await db.select({ pdf: table.pdf, sha256: table.pdfSha256 }).from(table).where(eq(table.id, id));
    const pdf = row && (await generatedPdf(row.pdf, row.sha256));
    const file = pdf ? { pdf } : null;
    const path = file ? uniquePath(paths, `${folder}/${safeName(number, 60)}.pdf`) : "";
    if (file) yield { path, content: file.pdf, compress: false };
    else problems.push(`Lieferschein ${number}: PDF fehlt.`);
    rows.push([
      number,
      issueDate,
      document.deliveryDate,
      document.buyer.name,
      document.reference.number,
      stornoAm.get(id) ?? null,
      ersetztDurch.get(id) ?? null,
      file ? createHash("sha256").update(file.pdf).digest("hex") : null,
      path.slice(folder.length + 1),
      id,
    ]);
  }
  yield {
    path: `${folder}/${folder}.csv`,
    content: csv(["Nummer", "Datum", "Lieferdatum", "Kunde", "Auftragsbestätigung", "Storniert", "Ersetzt durch", "SHA-256 PDF", "Datei PDF", "ID"], rows),
    compress: true,
  };
}
