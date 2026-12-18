import { expect, test } from "@playwright/test";
import type { ChildProcess } from "node:child_process";
import { appDatabaseUrlFuer } from "./durchlaeufe.ts";
import { beendet, type EigenerServer, starteEigenenServer, warteAufServer } from "./eigener-server.ts";

/*
 * Der gebaute Server muss sich auf SIGTERM selbst beenden. podman stop und docker stop warten zehn Sekunden
 * und schicken dann SIGKILL; ein Neustart (Update, systemctl restart) dauert sonst jedes Mal so lange und
 * bricht laufende Arbeit hart ab. Nitro schließt bei SIGTERM nur den HTTP-Server, offene Verbindungen zu
 * PostgreSQL halten den Prozess danach am Leben. Läuft nur gegen den gebauten Server (E2E_SERVER_COMMAND).
 */

const command = process.env.E2E_SERVER_COMMAND;
const port = Number(process.env.E2E_PORT ?? 3100) + 8;
/** Unter der Frist von podman stop (10 s); Nitro wartet bis zu 5 s auf laufende Anfragen */
const MAX_EXIT_MS = 8_000;

test.skip(!command, "nur gegen den gebauten Server (E2E_SERVER_COMMAND)");
test.setTimeout(60_000);

function exited(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (beendet(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

let server: EigenerServer;

test.beforeAll(async () => {
  server = starteEigenenServer(command!, { port, datenbank: appDatabaseUrlFuer(undefined, "beenden") });
  await warteAufServer(server, `http://localhost:${port}/login`);
});

test.afterAll(() => {
  server?.prozess.kill("SIGKILL");
});

test("beendet sich auf SIGTERM, auch mit offenen Verbindungen zur Datenbank", async () => {
  // Die Anmeldeseite fragt die Datenbank ab (gibt es schon ein Konto?), danach liegen Verbindungen im Pool
  const response = await fetch(`http://localhost:${port}/login`, { redirect: "manual" });
  expect(response.status).toBeLessThan(500);

  await expect.poll(server.stdout).toContain("Sperrtrigger: 0 Befunde, 0 Hinweise");
  expect(
    server
      .stdout()
      .split("\n")
      .filter((line) => line.includes("Sperrtrigger:")),
  ).toHaveLength(1);

  server.prozess.kill("SIGTERM");
  expect(await exited(server.prozess, MAX_EXIT_MS), server.ausgabe()).toBe(true);
});
