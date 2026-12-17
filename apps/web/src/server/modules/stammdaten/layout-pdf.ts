import { type Line, type PageText, readingBlocks, textColumns } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const MAX_BYTES = 16 * 1024 * 1024;

/** Ergänzt die PDF-Reihenfolge für Anschriften, die innerhalb einer Spalte umbrechen. */
function lesereihenfolgen(seite: PageText): string {
  const text = ({ words }: Line) => words.map((wort) => wort.text).join(" ");
  const inhalt = seite.lines.map(text).join("\n");
  const varianten = new Set([inhalt]);
  const { blocks } = readingBlocks(seite);
  for (const [i, { columns, rows }] of blocks.entries()) {
    // Ohne zusätzlichen Abstand sieht die letzte Adresszeile über zwei Zellen einer einzelnen Rechnungsposition wie eine Überschrift aus.
    // Prüfe die Spalten dann auch ohne die darunterliegende Rechnung.
    const ende = blocks[i + 1];
    const rechnung = blocks[i + 2];
    const variantenSpalten = [...columns];
    if (columns.length > 1 && ende?.rows.length === 1 && ende.columns.length === 1 && rechnung?.rows.length === 1 && rechnung.columns.length > 1) {
      const lines = [...rows, ...ende.rows].flatMap(({ cells }) => cells.map(({ line }) => line));
      variantenSpalten.push(...textColumns({ ...seite, lines }).columns);
    }
    for (const { lines } of variantenSpalten) {
      if (lines.length > 1) varianten.add(lines.map(text).join("\n"));
    }
  }
  // fehlendeAngaben entfernt Leerraum. Das Trennzeichen verhindert Treffer über zwei Varianten hinweg.
  return [...varianten].join("\u001e");
}

export function layoutSeiten(pdf: Uint8Array): Promise<string[]> {
  return mitPdf(pdf, 30_000, async (leser, quelle, signal) => {
    const pages = await leser.pageCount(quelle, { signal });
    const seiten: string[] = [];
    // let: Größe schon beim Lesen begrenzen.
    let bytes = 0;
    while (seiten.length < pages) {
      const seite = await leser.pageText(quelle, seiten.length + 1, { signal, includeDiagonal: true });
      if (seite.truncated || !seite.diagonalLines) throw new Error("Unvollständige Textebene");
      const text = [lesereihenfolgen(seite), ...seite.diagonalLines].join("\n");
      bytes += Buffer.byteLength(text);
      if (bytes > MAX_BYTES) throw new Error("Textebene zu groß");
      seiten.push(text);
    }
    return seiten;
  });
}
