import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";

// `bun run dev:daten` auf einer Datenbank mit Konto, etwa der eigenen Dev-Datenbank auf älterem Stand: bleibt unberührt
describe.skipIf(!testDatabaseUrl)("bun run dev:daten auf einer Datenbank mit Konto (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb({ freshDb: true });
    const { testdatenAnlegen } = await import("./anlegen.ts");
    await testdatenAnlegen();
    // Stand vor der letzten Migration (0473_belege_graph): die Datenbank eines älteren Branches oder Releases
    await sql.begin(async (tx) => {
      await tx`alter table inbox_settings drop constraint inbox_settings_transport`;
      await tx`alter table inbox_settings drop column transport`;
      await tx`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`;
    });
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("bricht ab, ohne zu migrieren", async () => {
    const lauf = spawnSync("bun", ["src/server/testdaten/cli.ts"], {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
      // MIGRATION_DATABASE_URL ginge vor DATABASE_URL: leer, damit nur die Testdatenbank gefragt wird
      env: { ...process.env, DATABASE_URL: testDatabaseUrl, MIGRATION_DATABASE_URL: "" },
      encoding: "utf8",
    });
    expect(lauf.status).toBe(1);
    expect(lauf.stderr).toContain("schon ein Konto");
    const spalte = await sql`select 1 from information_schema.columns where table_name = 'inbox_settings' and column_name = 'transport'`;
    expect(spalte).toHaveLength(0);
  }, 60_000);
});
