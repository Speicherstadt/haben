import type { Line } from "@speicherstadt/pdf";
import { tabellenText } from "../../pdf-tabellen.ts";

/** Position in Schreibrichtung, auch bei gedrehten Seiten. */
function anfang({ words, rotation }: Line): number {
  const { x, y, width, height } = words[0]!;
  return rotation === 0 ? x : rotation === 90 ? y : rotation === 180 ? -x - width : -y - height;
}

/** Der Kontaktimport erkennt die Spalten an den Zeichenpositionen der Überschriften.
 * Die breiteste Zelle bestimmt den Platz je Spalte, auch wenn in einer Zeile Werte fehlen. */
export async function wisoPageTexts(pdf: Uint8Array, maxPages: number) {
  const result = await tabellenText(pdf, maxPages, (zeilen) => {
    // Der Leser zählt die Spalten je Textblock neu. Fehlen in einem abgesetzten Kontakt ganze Spalten,
    // liegen die Werte trotzdem unter den Überschriften der Seite.
    const kopf = zeilen.find((row) => row.length === 6 && row[0]!.text === "Name, Anschrift" && row[1]!.text === "Telefon");
    const grenzen = kopf?.map(({ line }) => anfang(line));
    const rows = zeilen.map((row) =>
      row.map(({ line, column, text }) => {
        const x = anfang(line);
        // Wie der Leser bis zu vier Punkte Einzug im Kopf zulassen.
        const spalte = grenzen?.findLastIndex((grenze) => Math.round((grenze - x) * 100) <= 400);
        return { text, column: Math.max(column, spalte ?? 0) };
      }),
    );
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
