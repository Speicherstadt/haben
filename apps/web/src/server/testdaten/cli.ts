import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/*
 * `bun run dev:daten`: füllt eine leere Datenbank aus DATABASE_URL mit Testdaten für Dev-Server und Screenshots
 * (testdaten/anlegen.ts). Migriert vorher wie `bun run db:migrate`; eine Datenbank mit Konto bleibt unberührt.
 */

const web = fileURLToPath(new URL("../../../", import.meta.url));
const migration = spawnSync("bun", ["src/server/db/migrate.ts"], { cwd: web, stdio: "inherit" });
if (migration.status !== 0) process.exit(migration.status ?? 1);

// Erst nach der Migration laden: db/index.ts öffnet beim Import den Pool
const { closeDatabase } = await import("../db/index.ts");
const { testdatenAnlegen, TESTZUGANG } = await import("./anlegen.ts");

/** Legt an und meldet, was; 0 bei Erfolg, sonst 1 mit der Meldung */
async function ausfuehren(): Promise<number> {
  try {
    const start = performance.now();
    const angelegt = await testdatenAnlegen();
    console.log(`Testdaten angelegt in ${((performance.now() - start) / 1000).toFixed(1)} s:`);
    for (const [was, anzahl] of Object.entries(angelegt)) console.log(`  ${was}: ${anzahl}`);
    console.log(`Anmelden mit ${TESTZUGANG.email} und dem Passwort ${TESTZUGANG.password}`);
    return 0;
  } catch (fehler) {
    console.error(fehler instanceof Error ? fehler.message : fehler);
    return 1;
  } finally {
    await closeDatabase();
  }
}

process.exit(await ausfuehren());
