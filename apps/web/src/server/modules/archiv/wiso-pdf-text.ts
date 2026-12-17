import { alignTableRows, type TableRow, type Word } from "@speicherstadt/pdf";
import { tabellenText, zelltext } from "../../pdf-tabellen.ts";

/** Nur die Kontaktliste hat einen gemeinsamen Tabellenkopf für alle Textblöcke der Seite. */
function kontaktspalten(zeilen: TableRow[]) {
  const kopf = zeilen.findIndex(({ cells }) => cells.length === 6 && zelltext(cells[0]!) === "Name, Anschrift" && zelltext(cells[1]!) === "Telefon");
  if (kopf < 0) return zeilen;
  const { cells, rotation } = zeilen[kopf]!;
  // Bei mehr als vier Punkten Einzug reicht die Toleranz des Lesers nicht aus.
  // Nur ein Wert unter genau einer Überschrift darf deren Spaltenanfang erweitern.
  const senkrecht = rotation === 90 || rotation === 270;
  const anfang = (wort: Word) => (senkrecht ? wort.y : wort.x);
  const ende = (wort: Word) => anfang(wort) + (senkrecht ? wort.height : wort.width);
  const grenzen = cells.map(({ column, line }) => ({ column, line: { rotation, words: [...line.words] } }));
  for (const zeile of zeilen.slice(kopf + 1)) {
    if (zeile.rotation !== rotation) continue;
    for (const { line } of zeile.cells) {
      const wert = line.words[0]!;
      const treffer = grenzen.filter(({ line: titel }) => anfang(wert) < ende(titel.words[0]!) && ende(wert) > anfang(titel.words[0]!));
      if (treffer.length === 1) treffer[0]!.line.words.push(wert);
    }
  }
  return [...zeilen.slice(0, kopf), ...alignTableRows(zeilen.slice(kopf), { cells: grenzen, rotation })];
}

/** Der Kontaktimport erkennt die Spalten an den Zeichenpositionen der Überschriften.
 * Die breiteste Zelle bestimmt den Platz je Spalte, auch wenn in einer Zeile Werte fehlen. */
export async function wisoPageTexts(pdf: Uint8Array, maxPages: number) {
  const result = await tabellenText(pdf, maxPages, (zeilen) => {
    const rows = kontaktspalten(zeilen).map(({ cells }) => cells.map((cell) => ({ column: cell.column, text: zelltext(cell) })));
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
