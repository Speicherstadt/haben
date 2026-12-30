import { setTimeout as warten } from "node:timers/promises";
import { anstehendes } from "./anstehend.ts";
import { ladeKonfiguration } from "./env.ts";
import { firmenliste } from "./firmenliste.ts";
import { portal } from "./server.ts";

/* Startet das Firmenportal (#504) mit Bun; ohne gültige Konfiguration startet es nicht und nennt die Variablen. */

const ergebnis = ladeKonfiguration(process.env);
if ("fehler" in ergebnis) {
  console.error(`Firmenportal: Konfiguration ungültig\n${ergebnis.fehler.map((zeile) => `  ${zeile}`).join("\n")}`);
  process.exit(1);
}
const port = Number(process.env.PORT ?? 3000);
type Server = { requestIP: (request: Request) => { address: string } | null };
type Serve = (options: { port: number; fetch: (request: Request, server: Server) => Promise<Response> }) => unknown;
const runtime = globalThis as unknown as { Bun: { serve: Serve } };
const melden = (text: string) => console.error(text);
const liste = await firmenliste(ergebnis.config, melden);
const anstehend = anstehendes(ergebnis.config.anstehendDatei, melden);
const handler = portal(ergebnis.config, Date.now, liste.stand, anstehend.stand);
// Die Adresse der Verbindung zählt für die Begrenzung der Anmeldewege nur ohne X-Forwarded-For (grenze.ts)
runtime.Bun.serve({ port, fetch: (request, server) => handler(request, server.requestIP(request)?.address) });
console.log(`Firmenportal: ${ergebnis.config.firmen.length} Firmen, ${liste.stand().logos.size} Logos, ${ergebnis.config.url} (Port ${port})`);
/** So oft liest das Firmenportal PORTAL_FIRMEN_FILE und PORTAL_ANSTEHEND_FILE; geänderte Logos gelten erst mit der nächsten Änderung der Liste */
const LESEN_ALLE_MS = 5_000;
// Nacheinander statt mit setInterval: Hängt das Laufwerk, stauen sich keine Läufe
async function immerWieder(lesen: () => Promise<void>): Promise<void> {
  for (;;) {
    await lesen();
    await warten(LESEN_ALLE_MS);
  }
}
// Jede Datei für sich: Hängt das Lesen der einen, gilt für die andere weiter der neue Stand
await Promise.all([
  ...(ergebnis.config.firmenDatei ? [immerWieder(liste.pruefen)] : []),
  ...(ergebnis.config.anstehendDatei ? [immerWieder(anstehend.pruefen)] : []),
]);
