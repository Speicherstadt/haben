import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { kalenderjahr } from "@haben/core";
import { closeDatabase } from "../../db/index.ts";
import { userMessage } from "../../errors.ts";
import { runDatevImport } from "./datev-buchen.ts";
import { datevPaket, offeneRcFaelleAblehnen, rcAngaben } from "./datev-paket.ts";
import { externalImportSchema, runExternalImport, validateExternalImport } from "./index.ts";

const AUFRUF = `Aufruf: bun src/server/modules/datenimport/import-cli.ts --akteur migration:quelle [--anwenden]
  --paket bestand.json [--originale /pfad]
  --datev EXTF_Buchungsstapel.csv --quelle Name [--kontenrahmen SKR03] [--rc 94=eu --rc konto:3125=drittland --rc 2026/840=bau]
  § 13b: ohne --rc gilt der Vorschlag aus Schlüssel, Automatikkonto und Sachverhalt L+L`;

/** Zur Kontrolle eines Stapels über mehrere Jahre, in dem Haben das Jahr aus der Reihenfolge der Zeilen nimmt */
function entriesPerYear(entries: readonly { date: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { date } of entries) counts[kalenderjahr(date)] = (counts[kalenderjahr(date)] ?? 0) + 1;
  return counts;
}

/** Lokaler Betreiberimport; dieselbe Transaktion und dieselben Sperren wie die Geschäftslogik. */
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    paket: { type: "string" },
    datev: { type: "string" },
    quelle: { type: "string" },
    rc: { type: "string", multiple: true },
    kontenrahmen: { type: "string" },
    originale: { type: "string" },
    akteur: { type: "string" },
    anwenden: { type: "boolean" },
  },
});
try {
  if (!values.akteur?.trim() || !values.paket === !values.datev || (values.datev && !values.quelle?.trim())) throw new Error(AUFRUF);
  const stapel = values.datev ? datevPaket(await readFile(values.datev), values.quelle!.trim(), rcAngaben(values.rc ?? []), values.kontenrahmen) : null;
  offeneRcFaelleAblehnen(stapel?.rc ?? []);
  const input = stapel ? stapel.paket : externalImportSchema.parse(JSON.parse(await readFile(values.paket!, "utf8")));
  const directory = values.originale ? resolve(values.originale) : null;
  const file = (hash: string) => {
    if (!directory) throw new Error(`Das Paket enthält Originale: --originale angeben.\n${AUFRUF}`);
    return readFile(resolve(directory, `${hash}.pdf`));
  };
  if (!values.anwenden) {
    await validateExternalImport(input, file);
    console.log(
      JSON.stringify({
        structureAndOriginalHashesChecked: true,
        entries: input.entries.length,
        entriesPerYear: entriesPerYear(input.entries),
        settlements: (input.settlements?.length ?? 0) + input.entries.filter((e) => e.kind === "journal" && e.settles).length,
        // Zur Kontrolle: mit welchem Fall jede Buchung nach § 13b gebucht würde
        ...(stapel && { reverseCharge: Object.fromEntries(stapel.rc.map((b) => [b.externalId, b.fall])) }),
        targetNotChanged: true,
        note: "Zielbestand und Buchungsregeln werden beim Anwenden in einer Transaktion geprüft.",
      }),
    );
  } else
    console.log(JSON.stringify(stapel ? await runDatevImport(values.akteur.trim(), stapel.paket) : await runExternalImport(values.akteur.trim(), input, file)));
} catch (error) {
  // Datenbankfehler können SQL-Parameter mit Originalbelegen enthalten. Keine Rohfehler ausgeben.
  console.error(
    error instanceof Error && error.message === AUFRUF
      ? AUFRUF
      : (userMessage(error) ?? "Die Übernahme ist fehlgeschlagen. Der Bestand wurde nicht übernommen; Eingabe, Originaldateien und Installation prüfen."),
  );
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
