import type { GbrReport } from "../jahreserklaerung/index.ts";
import { csv, money, type CsvValue } from "./csv.ts";

/**
 * Feststellung als CSV; ein Vermerk von vor #2541 hält keinen Sonderbetrieb fest, die drei Spalten bleiben dann leer. Die
 * Spalten des Sonderbetriebs stehen hinten, damit eine Weiterverarbeitung der bisherigen Spalten nach Position weiter passt.
 */
export function gbrReportCsv(report: GbrReport): Uint8Array {
  const rows: CsvValue[][] = report.rows.flatMap((row) => {
    const sonder: Partial<typeof row.sonderbetrieb> = row.sonderbetrieb ?? {};
    if (row.gewicht === null && row.gewinnGesamt == null && row.einlagen === 0 && row.entnahmen === 0) return [];
    return [
      [
        report.year,
        row.number,
        row.name,
        row.gewicht,
        row.gewicht === null ? null : report.gewichtSumme,
        money(row.gewinnanteil),
        money(row.einlagen),
        money(row.entnahmen),
        money(sonder.verguetungen),
        money(sonder.einnahmen),
        money(sonder.ausgaben),
        money(row.gewinnGesamt ?? row.gewinnanteil),
      ],
    ];
  });
  const { einlagen, entnahmen } = report.ohneZuordnung;
  if (einlagen !== 0 || entnahmen !== 0)
    rows.push([report.year, null, "Ohne Zuordnung", null, null, null, money(einlagen), money(entnahmen), null, null, null, null]);
  return csv(
    [
      "Jahr",
      "Beteiligtennummer",
      "Name",
      "Anteil Zähler",
      "Anteil Nenner",
      "Gewinnanteil EUR",
      "Einlagen EUR",
      "Entnahmen EUR",
      "Sondervergütungen EUR",
      "Sonderbetriebseinnahmen EUR",
      "Sonderbetriebsausgaben EUR",
      "Gewinnanteil gesamt EUR",
    ],
    rows,
  );
}
