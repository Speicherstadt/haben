import { type CsvEnd, isBlankRow } from "./csv.ts";
import { zitat } from "./hinweise.ts";

/*
 * Bricht der Download einer CSV-Datei ab, endet sie mitten in einer Zeile (#4420). Der Rest der Zeile kann trotzdem einen
 * Umsatz ergeben, aus „-15,00“ etwa einen über −1,00 €. Ein fehlender Zeilenumbruch allein sagt nichts: Viele Banken
 * schreiben hinter die letzte Zeile keinen. Nicht anzusehen ist der Abbruch einer Datei, die genau hinter einer Zeile endet
 * (dafür stehen nach dem ersten Import die Eckdaten zum Vergleich da), in einem Text ohne Anführungszeichen in der letzten Spalte
 * oder vor einem nachgestellten Minus, wenn darüber nur Eingänge ohne Vorzeichen und Währung stehen.
 */

export interface RowLayout {
  /** Spalten je Datenzeile */
  width: number;
  /** Spalte mit der Währung */
  currencyColumn?: number;
  /** Spalten mit Betrag oder Datum: Ein Teil davon liest sich selbst als Betrag oder Datum */
  valueColumns?: number[];
}

/** `cut`: warum die letzte Zeile abgebrochen ist. `unsure`: ihr letzter Wert, dem nicht anzusehen ist, ob er vollständig ist */
export type Truncation = { cut: string } | { unsure: string };

/** Stellen hinter dem letzten Punkt oder Komma, auch mit Vorzeichen dahinter: 2 bei „15,00-“, 4 bei „01.10.2026“; „1.234“ sind Tausender */
function lastDigits(value: string): number {
  const digits = /[.,](\d+)[-+]?$/.exec(value)?.[1]?.length ?? 0;
  return digits === 3 ? 0 : digits;
}

const withoutCurrency = (value: string) => value.replace(/\s*(€|EUR)$/i, "");

/** Vergleicht den letzten Betrag oder Tag mit denen darüber: Schreibt die Bank alle gleich lang, ist ein kürzerer abgebrochen. */
function valueEnd(above: string[], value: string): Truncation | null {
  // Ein vollständiger Tag, auch mit Uhrzeit dahinter
  if (/^\d{4}-\d{2}-\d{2}|\d{2}[./]\d{2}[./]\d{4}$/.test(value)) return null;
  const cut = { cut: `der Wert ${zitat(value)} hört mittendrin auf` };
  const earlier = above.map(withoutCurrency);
  const amount = withoutCurrency(value);
  // Steht die Währung in jeder Zeile darüber hinter dem Betrag, zeigt sie, ob er vollständig ist
  if (above.length > 0 && above.every((v) => withoutCurrency(v) !== v)) return amount === value ? cut : null;
  const digits = lastDigits(amount);
  const usual = new Set(earlier.map(lastDigits));
  if (usual.size === 1 && !usual.has(digits) && digits < Math.max(...usual)) return cut;
  const signed = earlier.filter((v) => /[-+]$/.test(v)).length;
  if (signed > 0 && !/[-+]$/.test(amount)) return signed === earlier.length ? cut : { unsure: value };
  return usual.size > 0 && digits >= Math.max(2, ...usual) ? null : { unsure: value };
}

/** Ohne Währung nimmt Haben Euro an; ob sie fehlt, sagen nur die Zeilen darüber. */
function currencyEnd(above: string[], last: string[]): Truncation | null {
  const value = last.at(-1)!.trim();
  if (/^[A-Za-z]{3}$/.test(value)) return null;
  if (value !== "") return { cut: `die Währung ${zitat(value)} hört mittendrin auf` };
  const filled = above.filter((v) => v !== "").length;
  if (above.length > 0 && filled === 0) return null;
  return above.length > 0 && filled === above.length ? { cut: "die Währung fehlt" } : { unsure: last.findLast((v) => v.trim() !== "")! };
}

/** Endet die Datei ohne Zeilenumbruch und ohne Anführungszeichen in einem Feld, entscheidet der Vergleich mit den Zeilen darüber. */
function fieldEnd(earlier: string[][], last: string[], { currencyColumn, valueColumns = [] }: RowLayout): Truncation | null {
  const column = last.length - 1;
  const above = earlier.map((row) => (row[column] ?? "").trim());
  const value = last[column]!.trim();
  if (column === currencyColumn) return currencyEnd(above, last);
  if (!valueColumns.includes(column) || value === "") return null;
  return valueEnd(
    above.filter((v) => v !== ""),
    value,
  );
}

/**
 * Ob die letzte der Datenzeilen `rows` abgebrochen ist. Weniger Spalten als `width` zählen nur, wenn jede Zeile davor mehr hat:
 * Manche Banken lassen leere Spalten am Ende der Zeile weg.
 */
export function truncationOf(rows: string[][], layout: RowLayout, end: CsvEnd): Truncation | null {
  const last = rows.at(-1);
  if (last === undefined || end === "line-break") return null;
  if (end === "open-quote") return { cut: "am Ende fehlt ein Anführungszeichen" };
  if (isBlankRow(last)) return null;
  if (end === "half-character") return { cut: "das letzte Zeichen ist unvollständig" };
  const earlier = rows.slice(0, -1).filter((row) => !isBlankRow(row));
  const expected = earlier.reduce((least, row) => Math.min(least, row.length), layout.width);
  if (last.length < expected) return { cut: `${last.length} statt ${layout.width} Spalten` };
  if (end === "missing-field") return { cut: "die letzte Spalte ist leer" };
  return end === "field" ? fieldEnd(earlier, last, layout) : null;
}
