import { spawn } from "node:child_process";

/**
 * Startet alle Server eines E2E-Laufs gleichzeitig (start-server.ts je Server). Playwright startet die Server aus
 * `webServer` nacheinander und wartet auf jeden; bei 16 Servern dauerte das in der CI über eine Minute. Der erste Eintrag
 * in `webServer` ruft dieses Skript auf (playwright.config.ts), die übrigen warten nur, bis ihr Server antwortet.
 *
 * E2E_SERVER: je Server die Variablen, die er anders braucht als der Aufruf von Playwright. Endet ein Server, beendet das
 * Skript alle und endet mit Fehler: Playwright bricht den Lauf dann ab, statt auf eine Adresse zu warten, die nie antwortet.
 */

const server = JSON.parse(process.env.E2E_SERVER ?? "[]") as Record<string, string>[];
// Die Variablen eines Servers dürfen keinem anderen bleiben, auch wenn sie in diesem Aufruf stehen (die des ersten)
const eigene = new Set(server.flatMap((umgebung) => Object.keys(umgebung)));
const gemeinsam = Object.fromEntries(Object.entries(process.env).filter(([name]) => !eigene.has(name) && name !== "E2E_SERVER"));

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
