import { type Line, type PageText, tableRows, textColumns } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const MAX_BYTES = 16 * 1024 * 1024;

/** Prüft Textblöcke in PDF-Reihenfolge und umgebrochene Anschriften spaltenweise. */
function lesereihenfolgen(seite: PageText): string {
  const text = ({ words }: Line) => words.map((wort) => wort.text).join(" ");
  const inhalt = seite.lines.map(text).join("\n");
  const spalten = textColumns(seite)
    .columns.flatMap(({ lines }) => lines.map(text))
    .join("\n");
  // Eine schmale Nummernspalte weiter unten kann den Adressblock in einzelne Zeilen teilen.
  // Die Spaltennummer bleibt dabei über die Blockgrenze hinweg gleich.
  const durchgehend = tableRows(seite)
    .rows.flatMap(({ cells }) => cells)
    .sort((a, b) => a.column - b.column)
    .map(({ line }) => text(line))
    .join("\n");
  return [...new Set([inhalt, spalten, durchgehend])].join("\n");
}

export function layoutSeiten(pdf: Uint8Array): Promise<string[]> {
  return mitPdf(pdf, 30_000, async (leser, quelle, signal) => {
    const { pages } = await leser.info(quelle, { signal });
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
