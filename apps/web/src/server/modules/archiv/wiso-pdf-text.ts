import { tabellenText } from "../../pdf-tabellen.ts";

/** Der Kontaktimport bestimmt die Spalten an den Zeichenpositionen der Überschriften.
 * Zwei PDF-Punkte pro Zeichen lassen Platz für schmale Buchstaben. Auch bei extremen
 * Seitenmaßen darf eine Zelle nur begrenzt Leerzeichen erzeugen. */
export async function wisoPageTexts(pdf: Uint8Array, maxPages: number) {
  const result = await tabellenText(pdf, maxPages, (rows) => {
    const links = Math.min(...rows.flat().map((cell) => cell.start));
    return rows
      .map((row) =>
        row.reduce((line, cell) => {
          const start = Math.min(4096, Math.round((cell.start - links) / 2));
          return line.padEnd(Math.max(start, line.length + (line ? 2 : 0))) + cell.text;
        }, ""),
      )
      .join("\n");
  });
  // Unvollständige Zeilen können Beträge oder Teile einer Anschrift verlieren.
  return result && !result.cut ? { pages: result.pages, truncated: result.truncated } : null;
}
