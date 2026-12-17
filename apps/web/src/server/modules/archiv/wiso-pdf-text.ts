import { tabellenText } from "../../pdf-tabellen.ts";

/** Der Kontaktimport bestimmt die Spalten an den Zeichenpositionen der Überschriften.
 * Zwei PDF-Punkte pro Zeichen lassen Platz für schmale Buchstaben. Auch bei extremen
 * Seitenmaßen darf eine Zelle nur begrenzt Leerzeichen erzeugen. */
export async function wisoPageTexts(pdf: Uint8Array, maxPages: number) {
  const result = await tabellenText(pdf, maxPages, (rows) => {
    const positionen = rows
      .flat()
      .map((cell) => cell.start)
      .sort((a, b) => a - b);
    if (!positionen.length) return "";
    const links = positionen[0]!;
    const spalten = new Map<number, number>();
    // let: Leicht eingerückte Überschriften und ihre Werte teilen sich dieselbe Spaltenkante.
    let kante = links;
    for (const x of positionen) {
      if (x - kante > 3) kante = x;
      spalten.set(x, Math.min(4096, Math.round((kante - links) / 2)));
    }
    return rows
      .map((row) =>
        row.reduce((line, cell) => {
          const start = spalten.get(cell.start)!;
          return line.padEnd(Math.max(start, line.length + (line ? 2 : 0))) + cell.text;
        }, ""),
      )
      .join("\n");
  });
  // Unvollständige Zeilen können Beträge oder Teile einer Anschrift verlieren.
  return result && !result.cut ? { pages: result.pages, truncated: result.truncated } : null;
}
