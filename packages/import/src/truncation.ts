import { type CsvEnd, isBlankRow } from "./csv.ts";
import { zitat } from "./hinweise.ts";

/*
 * Bricht der Download einer CSV-Datei ab, endet sie mitten in einer Zeile (#4420). Der Rest der Zeile kann trotzdem einen
 * Umsatz ergeben, aus „-15,00“ etwa einen über −1,00 €. Ein fehlender Zeilenumbruch allein sagt nichts: Viele Banken
 * schreiben hinter die letzte Zeile keinen. Endet die Datei genau hinter einer Zeile, ist ihr der Abbruch nicht anzusehen;
 * dafür stehen nach dem ersten Import die Eckdaten zum Vergleich da.
 */

export interface RowLayout {
  /** Spalten je Datenzeile */
  width: number;
  /** Die letzte Spalte ist bei jedem Umsatz gefüllt */
  lastColumnFilled?: boolean;
  /** Spalten mit Betrag oder Datum: Ein Teil davon liest sich selbst als Betrag oder Datum */
  valueColumns?: number[];
}

/** Ziffern hinter dem letzten Punkt oder Komma, auch mit Währung dahinter: 2 bei „-15,00 €“, 4 bei „01.10.2026“ */
const lastDigits = (value: string): number => /[.,](\d+)(\s?(€|EUR))?$/.exec(value)?.[1]?.length ?? 0;

/** Der letzte Wert hört anders auf als alle Werte darüber; schreibt die Bank sie verschieden lang, sagt das nichts. */
function endsInsideValue(earlier: string[][], last: string[]): boolean {
  const cell = (row: string[]) => (row[last.length - 1] ?? "").trim();
  const usual = new Set(
    earlier
      .map(cell)
      .filter((value) => value !== "")
      .map(lastDigits),
  );
  return cell(last) !== "" && usual.size === 1 && !usual.has(lastDigits(cell(last)));
}

/**
 * Warum die letzte der Datenzeilen `rows` abgebrochen ist, sonst null. Weniger Spalten als `width` zählen nur, wenn jede
 * Zeile davor mehr hat: Manche Banken lassen leere Spalten am Ende der Zeile weg.
 */
export function truncationReason(rows: string[][], layout: RowLayout, end: CsvEnd): string | null {
  const last = rows.at(-1);
  if (last === undefined || end === "line-break") return null;
  if (end === "open-quote") return "das Anführungszeichen ist nicht geschlossen";
  if (isBlankRow(last)) return null;
  const earlier = rows.slice(0, -1).filter((row) => !isBlankRow(row));
  const expected = earlier.reduce((least, row) => Math.min(least, row.length), layout.width);
  if (last.length < expected) return `${last.length} statt ${layout.width} Spalten`;
  if (layout.lastColumnFilled && last.at(-1)!.trim() === "") return "die letzte Spalte ist leer";
  const inValue = end === "field" && layout.valueColumns?.includes(last.length - 1);
  return inValue && endsInsideValue(earlier, last) ? `der Wert ${zitat(last.at(-1)!.trim())} hört mittendrin auf` : null;
}
