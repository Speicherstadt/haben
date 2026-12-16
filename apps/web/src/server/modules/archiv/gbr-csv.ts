import type { gbrReport } from "../jahreserklaerung/index.ts";
import { csv, money, type CsvValue } from "./csv.ts";

export function gbrReportCsv(report: Awaited<ReturnType<typeof gbrReport>>): Uint8Array {
  const rows: CsvValue[][] = report.rows
    .filter((row) => row.gewicht !== null || row.einlagen !== 0 || row.entnahmen !== 0)
    .map((row) => [
      report.year,
      row.number,
      row.name,
      row.gewicht,
      row.gewicht === null ? null : report.gewichtSumme,
      money(row.gewinnanteil),
      money(row.einlagen),
      money(row.entnahmen),
    ]);
  const { einlagen, entnahmen } = report.ohneZuordnung;
  if (einlagen !== 0 || entnahmen !== 0) rows.push([report.year, null, "Ohne Zuordnung", null, null, null, money(einlagen), money(entnahmen)]);
  return csv(["Jahr", "Beteiligtennummer", "Name", "Anteil Zähler", "Anteil Nenner", "Gewinnanteil EUR", "Einlagen EUR", "Entnahmen EUR"], rows);
}
