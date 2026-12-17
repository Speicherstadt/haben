import { type Line, type PageText, textColumns } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const MAX_BYTES = 16 * 1024 * 1024;

/** Die PDF-Reihenfolge hält zusammenhängende Textblöcke zusammen. Bei zeilenweise gesetzten Tabellen
 * stehen Fortsetzungen erst in der zweiten Lesereihenfolge direkt unter ihrer Spalte. */
function lesereihenfolgen(seite: PageText): string {
  const text = ({ words }: Line) => words.map((wort) => wort.text).join(" ");
  const inhalt = seite.lines.map(text).join("\n");
  const spalten = textColumns(seite)
    .columns.flatMap(({ lines }) => lines.map(text))
    .join("\n");
  return inhalt === spalten ? inhalt : `${inhalt}\n${spalten}`;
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
