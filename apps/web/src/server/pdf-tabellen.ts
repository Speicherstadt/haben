import { isPdfError, type TableCell, type TableRow, tableRows } from "@speicherstadt/pdf";
import { mitPdf } from "./pdf-leser.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

export function zelltext({ line }: TableCell): string {
  return line.words.map((wort) => wort.text).join(" ");
}

/**
 * Auch leere Seiten zählen. Nach der letzten benötigten Seite bleibt der Rest des PDFs ungelesen. Ein ausgelasteter
 * Leser (busy) geht an den Aufrufer, damit er um einen neuen Versuch bitten kann; sonst null.
 */
export async function tabellenText(pdf: Uint8Array, maxPages: number, format: (rows: TableRow[]) => string, genug?: (text: string, seite: number) => boolean) {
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
        const text = format(tableRows(page).rows);
        bytes += Buffer.byteLength(text);
        if (bytes > MAX_OUTPUT) return null;
        cut ||= page.truncated;
        pages.push(text);
        if (genug?.(text, pages.length)) break;
      }
      return { pages, truncated: pageCount > pages.length, cut };
    });
  } catch (fehler) {
    // Die Meldung von busy nennt keinen Inhalt. Andere Fehler nicht nach außen geben.
    if (isPdfError(fehler) && fehler.code === "busy") throw fehler;
    return null;
  }
}
