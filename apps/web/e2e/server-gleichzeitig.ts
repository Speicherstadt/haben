import { spawn } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";

/**
 * Startet alle Server eines E2E-Laufs gleichzeitig (start-server.ts je Server). Playwright startet die Server aus
 * `webServer` nacheinander und wartet auf jeden; bei 16 Servern dauerte das in der CI über eine Minute. Der erste Eintrag
 * in `webServer` ruft dieses Skript auf (playwright.config.ts), die übrigen warten nur, bis ihr Server antwortet.
 *
 * E2E_SERVER: je Server die Variablen, die er anders braucht als der Aufruf von Playwright. Endet ein Server, beendet das
 * Skript alle und endet mit Fehler. Solange der erste Eintrag wartet, bricht Playwright dann ab; danach merken es die
 * Einträge, die noch auf ihren Server warten (server-warten.ts), an der Prozessnummer in E2E_SERVER_PID.
 */

const server = JSON.parse(process.env.E2E_SERVER ?? "[]") as Record<string, string>[];
// Die Variablen eines Servers dürfen keinem anderen bleiben, auch wenn sie in diesem Aufruf stehen (die des ersten)
const eigene = new Set(server.flatMap((umgebung) => Object.keys(umgebung)));
const gemeinsam = Object.fromEntries(Object.entries(process.env).filter(([name]) => !eigene.has(name) && name !== "E2E_SERVER" && name !== "E2E_SERVER_PID"));

// Antwortet auf einem Port schon ein alter Prozess, nähme ihn der Eintrag des Servers in `webServer` (reuseExistingServer),
// und der Entwicklungsserver von Vite wiche auf einen anderen Port aus: deshalb vorher abbrechen
// Playwright fragt localhost, das je nach System 127.0.0.1 oder ::1 ist
const belegt = await Promise.all(
  server.map(async ({ PORT }) => PORT !== undefined && (await Promise.all(["127.0.0.1", "::1"].map((host) => portBelegt(Number(PORT), host)))).some(Boolean)),
);
const alte = server.filter((_, index) => belegt[index]).map(({ PORT }) => PORT);
if (alte.length > 0) {
  console.error(`Auf Port ${alte.join(", ")} läuft schon ein Server, etwa aus einem abgebrochenen Lauf; erst beenden.`);
  process.exit(1);
}

function portBelegt(port: number, host: string): Promise<boolean> {
  return new Promise((ergebnis) => {
    const verbindung = connect({ port, host });
    verbindung.once("connect", () => {
      verbindung.destroy();
      ergebnis(true);
    });
    verbindung.once("error", () => ergebnis(false));
  });
}

const pidDatei = process.env.E2E_SERVER_PID;
if (pidDatei) {
  altePidDateienLoeschen(dirname(pidDatei));
  writeFileSync(pidDatei, String(process.pid));
}

// Playwright beendet dieses Skript mit SIGKILL, die Datei bleibt also liegen; die früherer Läufe hier aufräumen
function altePidDateienLoeschen(ordner: string) {
  for (const name of readdirSync(ordner).filter((name) => /^haben-e2e-server-\d+\.pid$/.test(name))) {
    const datei = join(ordner, name);
    if (!laeuft(Number(readFileSync(datei, "utf8")))) rmSync(datei, { force: true });
  }
}

function laeuft(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const kinder = server.map((umgebung) => spawn("bun", ["e2e/start-server.ts"], { stdio: "inherit", env: { ...gemeinsam, ...umgebung } }));

let beendet = false;
function alleBeenden(code: number, signal: NodeJS.Signals = "SIGTERM") {
  if (beendet) return;
  beendet = true;
  for (const kind of kinder) if (kind.exitCode === null) kind.kill(signal);
  process.exitCode = code;
}

for (const kind of kinder) {
  kind.on("error", (fehler) => {
    console.error(fehler);
    alleBeenden(1);
  });
  // Ein Server, der von selbst endet, ist ein Fehler, auch mit Code 0
  kind.on("exit", (code) => alleBeenden(code || 1));
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => alleBeenden(0, signal));
