import { HALF_CHARACTER } from "./decode.ts";

/**
 * Womit der Text aufhört: Zeilenumbruch, offenes oder geschlossenes Anführungszeichen, mitten in einem Zeichen aus mehreren Bytes,
 * hinter einem Trennzeichen, obwohl jede Zeile davor mit einem Anführungszeichen endet, sonst in einem Feld ohne Anführungszeichen
 */
export type CsvEnd = "line-break" | "open-quote" | "closed-quote" | "half-character" | "missing-field" | "field";

/**
 * Zerlegt CSV mit Anführungszeichen (RFC 4180) in Zeilen und Felder. Leere Zeilen entfallen nicht.
 * Ein Anführungszeichen öffnet nur am Feldanfang; mitten im Feld ist es ein normales Zeichen.
 */
export function splitCsv(text: string, delimiter: string): { rows: string[][]; end: CsvEnd } {
  const rows: string[][] = [];
  const endsQuoted: boolean[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fieldStart = true;
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += c;
      }
      i++;
      continue;
    }
    if (c === '"' && fieldStart) {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      row.push(field);
      rows.push(row);
      endsQuoted.push(text[i - 1] === '"');
      row = [];
      field = "";
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else {
      field += c;
    }
    fieldStart = c === delimiter || c === "\n" || c === "\r";
    i++;
  }
  if (field !== "" || row.length > 0 || quoted) {
    row.push(field);
    rows.push(row);
  }
  const alwaysQuoted = endsQuoted.includes(true) && rows.every((r, n) => endsQuoted[n] !== false || isBlankRow(r));
  return { rows, end: quoted ? "open-quote" : endOf(text, alwaysQuoted ? delimiter : null) };
}

function endOf(text: string, quotedDelimiter: string | null): CsvEnd {
  if (/[\r\n]$/.test(text)) return "line-break";
  if (text.endsWith(HALF_CHARACTER)) return "half-character";
  if (quotedDelimiter !== null && text.endsWith(quotedDelimiter)) return "missing-field";
  return text.endsWith('"') ? "closed-quote" : "field";
}

export const parseCsv = (text: string, delimiter: string): string[][] => splitCsv(text, delimiter).rows;

export function isBlankRow(row: string[]): boolean {
  return row.every((f) => f.trim() === "");
}
