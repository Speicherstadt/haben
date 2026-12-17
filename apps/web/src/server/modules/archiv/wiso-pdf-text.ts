import { tabellenText } from "../../pdf-tabellen.ts";

/** Der Kontaktimport erkennt die Spalten an den Zeichenpositionen der Überschriften.
 * Die breiteste Zelle bestimmt den Platz je Spalte, auch wenn in einer Zeile Werte fehlen. */
export async function wisoPageTexts(pdf: Uint8Array, maxPages: number) {
  const result = await tabellenText(pdf, maxPages, (rows) => {
    const breiten: number[] = [];
    for (const row of rows) {
      for (const { column, text } of row) breiten[column] = Math.max(breiten[column] ?? 0, text.length);
    }
    const positionen = [0];
    for (const breite of breiten) positionen.push(positionen.at(-1)! + breite + 2);
    return rows
      .map((row) =>
        row.reduce((line, { column, text }) => {
          const start = positionen[column]!;
          // Keine riesigen Leerläufe erzeugen oder Spalten beim Kürzen zusammenlegen.
          if (start > 4096) throw new Error("WISO-Tabelle zu breit");
          return line.padEnd(start) + text;
        }, ""),
      )
      .join("\n");
  });
  // Unvollständige Zeilen können Beträge oder Teile einer Anschrift verlieren.
  return result && !result.cut ? { pages: result.pages, truncated: result.truncated } : null;
}
