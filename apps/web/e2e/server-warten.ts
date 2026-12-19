import { existsSync, readFileSync } from "node:fs";

/**
 * Platzhalter für einen Eintrag in `webServer`, dessen Server e2e/server-gleichzeitig.ts startet: läuft, bis Playwright den
 * Server antworten sieht und ihn beendet. Endet server-gleichzeitig.ts vorher (ein Server ist abgestürzt), endet er mit
 * Fehler, damit Playwright sofort abbricht statt bis zum Zeitlimit zu warten.
 */

const pidDatei = process.env.E2E_SERVER_PID;

function laeuft(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

setInterval(() => {
  if (!pidDatei) return;
  const pid = existsSync(pidDatei) ? Number(readFileSync(pidDatei, "utf8")) : 0;
  if (pid && laeuft(pid)) return;
  console.error("Die Server von e2e/server-gleichzeitig.ts laufen nicht mehr; Fehler oben in der Ausgabe.");
  process.exit(1);
}, 1_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
