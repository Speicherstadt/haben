import { spawn } from "node:child_process";
import { testClient } from "../src/server/test-db-client.ts";

/**
 * Setzt die Datenbanken aller Server eines E2E-Laufs zurück und migriert sie (reset-db.ts, db:migrate).
 * Statt alle 10–14 Datenbanken eines Teils einzeln durch alle Migrationen zu schicken, wird pro Server und
 * Rollenpaar nur die erste Datenbank migriert und die übrigen per `CREATE DATABASE … TEMPLATE` geklont.
 * Der erste Eintrag in `webServer` ruft dieses Skript vor e2e/server-gleichzeitig.ts auf (playwright.config.ts).
 */

type Datenbank = { DATABASE_URL: string; MIGRATION_DATABASE_URL: string };

const datenbanken = JSON.parse(process.env.E2E_VORBEREITEN ?? "[]") as Datenbank[];

const migrationsUrl = (datenbank: Datenbank) => new URL(datenbank.MIGRATION_DATABASE_URL || datenbank.DATABASE_URL);

function e2eName(datenbank: Datenbank): string {
  const name = migrationsUrl(datenbank).pathname.slice(1);
  if (!/e2e$/i.test(name)) throw new Error(`Die E2E-Datenbank muss auf „e2e“ enden, nicht „${name}“: sie wird geleert.`);
  return name;
}

/** Datenbanken auf demselben Server mit derselben App- und Migrationsrolle können dieselbe Vorlage teilen */
function gruppeFuer(datenbank: Datenbank): string {
  const mig = migrationsUrl(datenbank);
  const app = new URL(datenbank.DATABASE_URL);
  return `${mig.host}|${mig.username}|${app.username}`;
}

function vorbereiten(datenbank: Datenbank): Promise<void> {
  return new Promise((fertig, fehler) => {
    const kind = spawn("bun e2e/reset-db.ts && bun run db:migrate", {
      shell: true,
      env: { ...process.env, ...datenbank },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let ausgabe = "";
    kind.stdout.on("data", (teil: Buffer) => (ausgabe += teil));
    kind.stderr.on("data", (teil: Buffer) => (ausgabe += teil));
    kind.on("error", fehler);
    kind.on("exit", (code) => {
      if (code === 0) return fertig();
      fehler(new Error(`Vorbereiten von ${e2eName(datenbank)} schlug fehl (Code ${code}):\n${ausgabe}`));
    });
  });
}

async function klonen(vorlage: Datenbank, ziele: readonly Datenbank[]): Promise<void> {
  if (ziele.length === 0) return;
  const vorlageName = e2eName(vorlage);
  const mig = migrationsUrl(vorlage);
  const app = new URL(vorlage.DATABASE_URL);
  const migRole = decodeURIComponent(mig.username);
  const appRole = decodeURIComponent(app.username);
  const adminUrl = Object.assign(new URL(mig), { pathname: "/postgres" }).toString();
  const admin = testClient(adminUrl, { max: 1, onnotice: () => {} });
  try {
    for (const ziel of ziele) {
      const zielName = e2eName(ziel);
      if (zielName === vorlageName) continue;
      await admin`drop database if exists ${admin(zielName)} with (force)`;
      await admin`create database ${admin(zielName)} template ${admin(vorlageName)}`;
      // CREATE DATABASE … TEMPLATE übernimmt Objekte und Schema-/Tabellenrechte, aber keine Rechte auf Datenbankebene
      // (REVOKE TEMPORARY / GRANT CONNECT aus grantApplicationAccess in src/server/db/roles.ts).
      if (appRole && appRole !== migRole) {
        await admin`revoke temporary on database ${admin(zielName)} from public`;
        await admin`grant connect on database ${admin(zielName)} to ${admin(appRole)}`;
      }
    }
  } finally {
    await admin.end();
  }
}

const gruppen = new Map<string, Datenbank[]>();
for (const datenbank of datenbanken) {
  const schluessel = gruppeFuer(datenbank);
  gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), datenbank]);
}

for (const [erste, ...rest] of gruppen.values()) {
  if (!erste) continue;
  await vorbereiten(erste);
  await klonen(erste, rest);
}
const geklont = Math.max(0, datenbanken.length - gruppen.size);
console.log(
  `${datenbanken.length} Datenbanken zurückgesetzt und migriert (${gruppen.size} ${gruppen.size === 1 ? "Vorlage" : "Vorlagen"}, ${geklont} geklont)`,
);
