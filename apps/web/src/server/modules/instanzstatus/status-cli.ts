import { parseArgs } from "node:util";
import type { Anstehend, InstanzStatus } from "./anstehend.ts";

/*
 * haben status [--json]: Version, ERiC, letzte Sicherung und Speicher; als JSON dazu das Zeichen der Firma und was in ihr
 * ansteht (#4220), für deploy/instanzen/haben-instanzen.ts und das Firmenportal. deploy/haben.sh startet dieses Skript; in
 * betrieb/cli.ts geht es nicht, weil betrieb Rechnungen und Fristen nicht verwenden darf (scripts/modulgrenzen/schichten.ts).
 */
const HILFE = `Aufruf: haben status [--json]

Zeigt Version, ERiC, letzte Sicherung und Speicher. --json gibt dasselbe für Skripte aus, dazu das Zeichen der Firma, die
Anzahl überfälliger Rechnungen und die nächste Frist.`;

function argumente(): { json: boolean; hilfe: boolean } | null {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
      allowPositionals: true,
    });
    return positionals.join(" ") === "status" ? { json: values.json === true, hilfe: values.help === true } : null;
  } catch {
    return null;
  }
}

/** Scheitern die Angaben, bleibt der Stand: update und die Übersicht der Instanzen brauchen ihn auch dann */
async function anstehendOderNull(datenbankCode: (error: unknown) => string): Promise<Anstehend | null> {
  try {
    const { anstehend } = await import("./anstehend.ts");
    return await anstehend();
  } catch (error) {
    console.error(`Überfällige Rechnungen und nächste Frist konnten nicht gelesen werden${datenbankCode(error)}`);
    return null;
  }
}

async function ausgeben(json: boolean): Promise<void> {
  // Erst hier: Die Datenbank prüft beim Laden die Umgebung, Hilfe und Aufruffehler gehen auch ohne
  const { closeDatabase } = await import("../../db/index.ts");
  const { betriebsStatus, datenbankCode, datenbankFehler, statusAlsText } = await import("../betrieb/index.ts");
  try {
    const status = await betriebsStatus();
    if (!json) {
      console.log(statusAlsText(status));
      return;
    }
    const ausgabe: InstanzStatus = { ...status, anstehend: await anstehendOderNull(datenbankCode) };
    console.log(JSON.stringify(ausgabe));
  } catch (error) {
    datenbankFehler("Der Stand konnte nicht gelesen werden", error);
  } finally {
    await closeDatabase();
  }
}

const args = argumente();
if (args?.hilfe) console.log(HILFE);
else if (args) await ausgeben(args.json);
else {
  console.error(HILFE);
  process.exitCode = 2;
}
