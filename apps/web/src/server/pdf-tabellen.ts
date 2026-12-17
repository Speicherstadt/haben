import type { Line, PageText } from "@speicherstadt/pdf";
import { mitPdf } from "./pdf-leser.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

/** Zeilenmitte und Spaltenanfang in Leserichtung, auch bei gedrehten Belegen. */
function tableCell({ words, rotation }: Line) {
  const word = words[0]!;
  const x = word.x + word.width / 2;
  const y = word.y + word.height / 2;
  const vertical = rotation === 90 || rotation === 270;
  const direction = rotation === 180 || rotation === 270 ? -1 : 1;
  return {
    rotation,
    start: direction * (vertical ? word.y : word.x) - (direction < 0 ? (vertical ? word.height : word.width) : 0),
    row: direction * (vertical ? -x : y),
    height: vertical ? word.width : word.height,
    text: words.map((w) => w.text).join(" "),
  };
}

/** MuPDF liefert Tabellenzellen als eigene Zeilen, teils spaltenweise. Kleine Höhenunterschiede innerhalb einer Zeile ausgleichen. */
function zeilen(page: PageText) {
  const cells = page.lines.map(tableCell).sort((a, b) => a.rotation - b.rotation || a.row - b.row);
  const rows: (typeof cells)[] = [];
  for (const cell of cells) {
    const last = rows.at(-1);
    const first = last?.[0];
    if (last && first && first.rotation === cell.rotation && cell.row - first.row <= Math.min(first.height, cell.height) / 3) {
      last.push(cell);
    } else rows.push([cell]);
  }
  return rows.map((row) => row.sort((a, b) => a.start - b.start));
}

/** Leere Seiten bleiben für die Seitennummern erhalten. Seitenlimit und gekürzte Texte haben getrennte Hinweise. */
export async function tabellenText(pdf: Uint8Array, maxPages: number, format: (rows: ReturnType<typeof zeilen>) => string) {
  try {
    return await mitPdf(pdf, TIMEOUT_MS, async (reader, source, signal) => {
      const info = await reader.info(source);
      const pages: string[] = [];
      // let: Größe beim Lesen begrenzen, ohne alle Wörter und Koordinaten im Speicher zu halten.
      let bytes = 0;
      // let: Die Wortgrenze des Lesers gilt je Seite, der Hinweis für das ganze Dokument.
      let cut = false;
      while (pages.length < Math.min(info.pages, maxPages)) {
        signal.throwIfAborted();
        const page = await reader.pageText(source, pages.length + 1);
        const text = format(zeilen(page));
        bytes += Buffer.byteLength(text);
        if (bytes > MAX_OUTPUT) return null;
        cut ||= page.truncated;
        pages.push(text);
      }
      return { pages, truncated: info.pages > maxPages, cut };
    });
  } catch {
    // Keine Fehler mit Beleginhalt nach außen geben.
    return null;
  }
}
