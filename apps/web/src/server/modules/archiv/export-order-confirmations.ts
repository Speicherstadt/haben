import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { csv, type CsvValue, money } from "./csv.ts";
import { safeName, uniquePath } from "./export-paths.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { generatedPdf } from "../../erzeugtes-pdf.ts";

export async function* orderConfirmationFiles(year: number): AsyncGenerator<ArchiveFile> {
  const table = schema.orderConfirmations;
  const confirmations = await db
    .select({ id: table.id, number: table.number, issueDate: table.issueDate, document: table.document })
    .from(table)
    .where(eq(table.numberYear, year))
    .orderBy(asc(table.issueDate), asc(table.numberCounter));
  if (!confirmations.length) return;

  const paths = new Set<string>();
  const rows: CsvValue[][] = [];
  const folder = "auftragsbestaetigungen";
  for (const { id, number, issueDate, document } of confirmations) {
    // Je Zeile geladen wie bei Rechnungen und Angeboten, damit nicht alle PDFs eines Jahres zugleich im Speicher liegen;
    // die Zeile gibt es, denn die Tabelle ist nur anhängbar, und ein PDF ist Pflicht (order_confirmations_has_pdf)
    const [file] = await db.select({ pdf: table.pdf, sha256: table.pdfSha256 }).from(table).where(eq(table.id, id));
    const pdf = (await generatedPdf(file!.pdf, file!.sha256))!;
    const path = uniquePath(paths, `${folder}/${safeName(number, 60)}.pdf`);
    yield { path, content: pdf, compress: false };
    const { buyer, quoteReference, totals } = document;
    rows.push([
      number,
      issueDate,
      buyer.name,
      quoteReference?.number,
      money(totals.net),
      money(totals.tax),
      money(totals.gross),
      createHash("sha256").update(pdf).digest("hex"),
      path.slice(folder.length + 1),
      id,
    ]);
  }
  yield {
    path: `${folder}/${folder}.csv`,
    content: csv(["Nummer", "Datum", "Kunde", "Angebot", "Netto", "USt", "Brutto", "SHA-256 PDF", "Datei PDF", "ID"], rows),
    compress: true,
  };
}
