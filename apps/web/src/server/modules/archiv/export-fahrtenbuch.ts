import { tripLogsOfYear } from "../fahrtenbuch/index.ts";
import { safeName, uniquePath } from "./export-paths.ts";
import type { ArchiveFile } from "./export-zip.ts";

const encoder = new TextEncoder();

/** fahrtenbuch/<Bezeichnung-Kennzeichen>.csv und .pdf (#1092), je Fahrzeug mit Einträgen im Jahr */
export async function* tripLogFiles(year: number, problems: string[], heute: string): AsyncGenerator<ArchiveFile> {
  const used = new Set<string>();
  for await (const { vehicle, csv, pdf } of tripLogsOfYear(year, heute)) {
    const path = uniquePath(used, `fahrtenbuch/${safeName(`${vehicle.name}-${vehicle.licensePlate}`, 80, "Fahrzeug")}`);
    yield { path: `${path}.csv`, content: encoder.encode(csv), compress: true };
    // Ein PDF, das sich nicht setzen lässt, hält das Archiv nicht auf; die Zeilen stehen in der CSV
    try {
      yield { path: `${path}.pdf`, content: pdf(), compress: false };
    } catch (error) {
      problems.push(`Fahrtenbuch ${vehicle.licensePlate} ${year}: PDF nicht erstellt – ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
