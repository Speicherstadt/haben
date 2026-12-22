/*
 * Übersetzt den gebauten Server (apps/web/.output/server) vorab in Maschinencode (#3695). Bun lädt ihn mit
 * `bun --aot-program-file` und spart damit das Übersetzen bei jedem Start und den Speicher dafür. Im Image startet ihn
 * der Entrypoint mit HABEN_AOT=ja, sonst bleibt es bei .output/server/index.mjs. Bun nennt das Verfahren experimentell.
 *
 * Das Programm enthält Bun nicht (`runtime: false`) und läuft nur mit genau der Version und Plattform, mit der es
 * übersetzt wurde; Build- und Laufzeit-Stufe des Containerfile nehmen dasselbe Bun. So bleibt `process.execPath` das
 * normale Bun, mit dem die App ihre Kindprozesse startet (ERiC, Belegvorschau, Satz der Belege).
 *
 * Aufruf nach `bun run build`: bun scripts/container/aot.ts [--vorab <Datei>]
 * Die Datei aus --vorab läuft vor dem Server; `--preload` wertet Bun für ein solches Programm nicht aus (e2e/vorab.ts).
 */
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AUSSEN } from "./laufzeit.ts";

export const PROGRAMM = "apps/web/.output/haben-server.aot";

interface Auftrag {
  /** Ausgabe von Nitro mit server/ und public/ */
  ausgabe: string;
  /** Aus ihr liest der Server die Version (app-version.ts) */
  paketJson: string;
  ziel: string;
  /** Pakete, die der Server zur Laufzeit aus node_modules lädt */
  aussen: string[];
  vorab?: string;
}

export async function vorabUebersetzen({ ausgabe, paketJson, ziel, aussen, vorab }: Auftrag): Promise<void> {
  // Übersetzt wird eine Kopie von server/: Neben public/ hielte Bun die Skripte für den Browser für Code des Servers und
  // übersetzte sie mit, was das Programm fast verdoppelt
  const ordner = mkdtempSync(join(tmpdir(), "haben-aot-"));
  try {
    const server = join(ordner, "server");
    cpSync(join(ausgabe, "server"), server, { recursive: true });
    const einstieg = join(server, vorab ? "mit-vorab.mjs" : "index.mjs");
    // Nacheinander wie mit --preload: Zwei `import` nebeneinander warten nicht aufeinander, sobald die erste Datei
    // `await` nutzt
    if (vorab) writeFileSync(einstieg, `await import(${JSON.stringify(resolve(vorab))});\nawait import("./index.mjs");\n`);
    const ergebnis = await Bun.build({
      entrypoints: [einstieg],
      target: "bun",
      root: ordner,
      external: aussen,
      compile: {
        aot: true,
        runtime: false,
        outfile: resolve(ziel),
        // Liegen im Programm neben server/, wie in .output und im Repository darüber
        assets: [resolve(ausgabe, "public"), resolve(paketJson)],
        // Wie beim Start mit `bun .output/server/index.mjs`: Pakete von außen und eine .env im Arbeitsverzeichnis
        autoloadPackageJson: true,
        autoloadDotenv: true,
      },
      throw: false,
    });
    // Hinter `import()` ist ein fehlendes Paket für Bun hier nur eine Warnung; auffallen würde es erst beim Aufruf
    const fehler = ergebnis.logs.filter((log) => log.level === "error" || log.message.includes("Could not resolve"));
    if (!ergebnis.success || fehler.length > 0) {
      for (const log of fehler) console.error(log);
      throw new Error(`${ausgabe}/server ließ sich nicht vorab übersetzen`);
    }
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { vorab } = parseArgs({ options: { vorab: { type: "string" } } }).values;
  if (!existsSync("apps/web/.output/server")) throw new Error("apps/web/.output/server fehlt; vorher bun run build");
  await vorabUebersetzen({ ausgabe: "apps/web/.output", paketJson: "package.json", ziel: PROGRAMM, aussen: AUSSEN.map((a) => a.paket), vorab });
}
