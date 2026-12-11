import { appendTextRun, type FormattedTextRun } from "./text-format.ts";

/** Die Abschnitte zwischen zwei Stellen des gelesenen Texts, mit ihrer Auszeichnung; gleich ausgezeichnete Nachbarn in einem */
export function runsBetween(runs: readonly FormattedTextRun[], from: number, to: number): FormattedTextRun[] {
  // `start`: Stelle, an der ein Abschnitt beginnt, die Länge aller davor. appendTextRun fasst gleich ausgezeichnete Nachbarn
  // im Ergebnis zusammen, das der Akkumulator trägt
  return runs.reduce<{ start: number; result: FormattedTextRun[] }>(
    ({ start, result }, run) => {
      appendTextRun(result, { ...run, text: run.text.slice(Math.max(from - start, 0), Math.max(to - start, 0)) });
      return { start: start + run.text.length, result };
    },
    { start: 0, result: [] },
  ).result;
}
