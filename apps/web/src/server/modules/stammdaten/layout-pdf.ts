import type { PageText } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const MAX_BYTES = 16 * 1024 * 1024;

/** Die PDF-Reihenfolge hält zusammenhängende Textblöcke zusammen. Bei zeilenweise gesetzten Tabellen
 * stehen Fortsetzungen erst in der zweiten Lesereihenfolge direkt unter ihrer Spalte. */
function lesereihenfolgen(seite: PageText): string {
  const zeilen = seite.lines.map(({ words }) => ({
    links: Math.round(words[0]!.x),
    oben: words[0]!.y,
    text: words.map((wort) => wort.text).join(" "),
  }));
  const inhalt = zeilen.map((z) => z.text).join("\n");
  const spalten = zeilen
    .sort((a, b) => a.links - b.links || a.oben - b.oben)
    .map((z) => z.text)
    .join("\n");
  return inhalt === spalten ? inhalt : `${inhalt}\n${spalten}`;
}

export function layoutSeiten(pdf: Uint8Array): Promise<string[]> {
  return mitPdf(pdf, 30_000, async (leser, quelle, signal) => {
    const { pages } = await leser.info(quelle);
    const seiten: string[] = [];
    // let: Größe schon beim Lesen begrenzen.
    let bytes = 0;
    while (seiten.length < pages) {
      signal.throwIfAborted();
      const seite = await leser.pageText(quelle, seiten.length + 1, { includeDiagonal: true });
      if (seite.truncated || !seite.diagonalLines) throw new Error("Unvollständige Textebene");
      const text = [lesereihenfolgen(seite), ...seite.diagonalLines].join("\n");
      bytes += Buffer.byteLength(text);
      if (bytes > MAX_BYTES) throw new Error("Textebene zu groß");
      seiten.push(text);
    }
    return seiten;
  });
}
