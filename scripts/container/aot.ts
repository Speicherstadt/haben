/*
 * Übersetzt den gebauten Server (apps/web/.output/server) vorab in Maschinencode (#3695). Bun lädt ihn mit
 * `bun --aot-program-file` und spart damit das Übersetzen im laufenden Betrieb und den Speicher dafür. Im Image startet ihn
 * der Entrypoint mit HABEN_AOT=ja, sonst bleibt es bei .output/server/index.mjs. Bun nennt das Verfahren experimentell.
 *
 * Das Programm enthält Bun nicht (`runtime: false`) und läuft nur mit genau der Version und Plattform, mit der es
 * übersetzt wurde; Build- und Laufzeit-Stufe des Containerfile nehmen dasselbe Bun. So bleibt `process.execPath` das
 * normale Bun, mit dem die App ihre Kindprozesse startet (ERiC, Belegvorschau, Satz der Belege).
 *
 * Aufruf nach `bun run build`: bun scripts/container/aot.ts [--vorab <Datei>]
 * Die Datei aus --vorab läuft vor dem Server; mit `--preload` startet ein solches Programm nicht (e2e/vorab.ts).
 */
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AUSSEN } from "./laufzeit.ts";

export const PROGRAMM = "apps/web/.output/haben-server.aot";

/**
 * Für Bun nur Warnungen, das Programm scheitert damit aber erst beim Aufruf der Stelle: ein nicht auflösbares Paket hinter
 * `import()` und eine gelesene Datei, die nicht in `assets` steht (https://bun.com/docs/compiler/compatibility)
 */
const ABBRUCH = /^TS(100151|100098)\b/;
/** Ein regulärer Ausdruck, der erst im Betrieb entsteht; rund hundert Stellen, alle ohne Folgen */
const OHNE_FOLGEN = /^TS100058\b/;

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
        // Bun rät dazu bei fremden Eingaben (Belege, Mails, CSV); `proof-checks` dagegen kostete ein Drittel des Durchsatzes
        aotHarden: ["bounds-checks"],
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
    for (const log of ergebnis.logs) if (!OHNE_FOLGEN.test(log.message)) console.error(log);
    if (!ergebnis.success || ergebnis.logs.some((log) => ABBRUCH.test(log.message))) {
      // Nach einer Warnung hat Bun das Programm schon geschrieben
      rmSync(ziel, { force: true });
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
