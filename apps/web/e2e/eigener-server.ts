import { type ChildProcess, spawn } from "node:child_process";
import { serverEnvironment } from "./server-env.ts";

/** Ein zweiter, vom Test selbst gestarteter Server (beenden.spec.ts, langsame-anfrage.spec.ts) */
export interface EigenerServer {
  prozess: ChildProcess;
  /** Was der Server bisher auf stdout geschrieben hat */
  stdout: () => string;
  /** stdout und stderr zusammen, in der Reihenfolge des Eintreffens */
  ausgabe: () => string;
}

/**
 * Startet `befehl` (der gebaute Server aus E2E_SERVER_COMMAND) auf `port` gegen `datenbank`. stdout und stderr werden
 * gesammelt: Endet der Server zu früh, nennt `warteAufServer` den Grund, statt nur „nicht erreichbar“ (#3429).
 */
export function starteEigenenServer(befehl: string, { port, datenbank }: { port: number; datenbank: string }): EigenerServer {
  let stdout = "";
  let ausgabe = "";
  // exec: kill() trifft den Server selbst, nicht nur die Shell
  const prozess = spawn("sh", ["-c", `exec ${befehl}`], {
    stdio: ["ignore", "pipe", "pipe"],
    env: serverEnvironment({
      ...process.env,
      DATABASE_URL: datenbank,
      PORT: String(port),
      BETTER_AUTH_URL: `http://localhost:${port}`,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
      HABEN_ENCRYPTION_KEY: process.env.HABEN_ENCRYPTION_KEY ?? Buffer.alloc(32, 7).toString("base64"),
      HABEN_SCHEDULER: "off",
      HABEN_SETUP_CODE: "e2e-einrichtungscode",
    }),
  });
  prozess.stdout?.on("data", (teil: Buffer) => {
    stdout += teil.toString();
    ausgabe += teil.toString();
  });
  prozess.stderr?.on("data", (teil: Buffer) => {
    ausgabe += teil.toString();
  });
  return { prozess, stdout: () => stdout, ausgabe: () => ausgabe };
}

export function beendet(prozess: ChildProcess): boolean {
  return prozess.exitCode !== null || prozess.signalCode !== null;
}

function grund(server: EigenerServer): string {
  const { exitCode, signalCode } = server.prozess;
  const ende = signalCode ? `Signal ${signalCode}` : exitCode !== null ? `Exit-Code ${exitCode}` : "läuft noch";
  const letzte = server.ausgabe().trimEnd().split("\n").slice(-30).join("\n");
  return `${ende}; Ausgabe des Servers:\n${letzte || "(keine)"}`;
}

/** Wartet bis zu 30 s, bis `url` antwortet; ist der Prozess vorher beendet, scheitert sie sofort mit dem Grund */
export async function warteAufServer(server: EigenerServer, url: string): Promise<void> {
  for (let versuch = 0; versuch < 60; versuch++) {
    if (beendet(server.prozess)) throw new Error(`Server für ${url} hat sich beendet, bevor er antwortete (${grund(server)})`);
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`Server unter ${url} nicht erreichbar (${grund(server)})`);
}
