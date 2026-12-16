import type { Box, PageText } from "@speicherstadt/pdf";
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

/** Die Suche ignoriert Großschreibung. Treffer aus der Wortliste daher im Original prüfen, damit etwa
 * „Entwurf einer Zeichnung“ nicht als Vermerk zählt. Nur schräge Schrift fehlt in der Wortliste.
 * Wortkoordinaten sind auf Hundertstel Punkt gerundet, die Treffer der Suche nicht. */
function inWortliste(seite: PageText, box: Box): boolean {
  return seite.lines.some(({ words, rotation }) => {
    const senkrecht = rotation === 90 || rotation === 270;
    return words.some(
      (wort) =>
        (senkrecht ? box.width <= wort.width + 0.01 : box.height <= wort.height + 0.01) &&
        box.x >= wort.x - 0.01 &&
        box.x <= wort.x + wort.width + 0.01 &&
        box.y >= wort.y - 0.01 &&
        box.y <= wort.y + wort.height + 0.01,
    );
  });
}

/** Der Leser lässt diagonale Schrift in der Wortliste aus. Die Suche findet auch den schrägen Entwurfsvermerk. */
export function layoutSeiten(pdf: Uint8Array, vermerk?: string): Promise<string[]> {
  return mitPdf(pdf, 30_000, async (leser, quelle, signal) => {
    const { pages } = await leser.info(quelle);
    signal.throwIfAborted();
    const suche = vermerk ? await leser.search(quelle, vermerk) : undefined;
    if (suche?.truncated) throw new Error("Unvollständige Suche");
    const seiten: string[] = [];
    // let: Größe schon beim Lesen begrenzen.
    let bytes = 0;
    while (seiten.length < pages) {
      signal.throwIfAborted();
      const nr = seiten.length + 1;
      const seite = await leser.pageText(quelle, nr);
      if (seite.truncated) throw new Error("Unvollständige Textebene");
      const schraeg = suche?.hits.some((treffer) => treffer.page === nr && treffer.boxes.every((box) => !inWortliste(seite, box)));
      const text = lesereihenfolgen(seite) + (schraeg ? `\n${vermerk}` : "");
      bytes += Buffer.byteLength(text);
      if (bytes > MAX_BYTES) throw new Error("Textebene zu groß");
      seiten.push(text);
    }
    return seiten;
  });
}
