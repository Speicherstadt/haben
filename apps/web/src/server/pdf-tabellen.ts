import { type PageText, tableRows } from "@speicherstadt/pdf";
import { mitPdf } from "./pdf-leser.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

function zeilen(page: PageText) {
  return tableRows(page).rows.map(({ cells }) => cells.map(({ column, line }) => ({ column, line, text: line.words.map((wort) => wort.text).join(" ") })));
}

/** Auch leere Seiten zählen. Nach der letzten benötigten Seite bleibt der Rest des PDFs ungelesen. */
export async function tabellenText(
  pdf: Uint8Array,
  maxPages: number,
  format: (rows: ReturnType<typeof zeilen>) => string,
  genug?: (text: string, seite: number) => boolean,
) {
  try {
    return await mitPdf(pdf, TIMEOUT_MS, async (reader, source, signal) => {
      const pageCount = await reader.pageCount(source, { signal });
      const pages: string[] = [];
      // let: Größe beim Lesen begrenzen, ohne alle Wörter und Koordinaten im Speicher zu halten.
      let bytes = 0;
      // let: Die Wortgrenze des Lesers gilt je Seite, der Hinweis für das ganze Dokument.
      let cut = false;
      while (pages.length < Math.min(pageCount, maxPages)) {
        const page = await reader.pageText(source, pages.length + 1, { signal });
        const text = format(zeilen(page));
        bytes += Buffer.byteLength(text);
        if (bytes > MAX_OUTPUT) return null;
        cut ||= page.truncated;
        pages.push(text);
        if (genug?.(text, pages.length)) break;
      }
      return { pages, truncated: pageCount > pages.length, cut };
    });
  } catch {
    // Keine Fehler mit Beleginhalt nach außen geben.
    return null;
  }
}
