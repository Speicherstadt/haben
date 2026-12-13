import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testClient } from "../test-db-client.ts";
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

// Der Weg aus docs/entwicklung.md, Testdaten: `createdb`, dann `bun run dev:daten` migriert und füllt
describe.skipIf(!testDatabaseUrl)("bun run dev:daten auf einer leeren Datenbank (Postgres)", () => {
  let admin: postgres.Sql;
  let leer: URL;

  beforeAll(async () => {
    await setupTestDb({ freshDb: true });
    admin = testClient(testDatabaseUrl!);
    leer = new URL(testDatabaseUrl!);
    leer.pathname = `${leer.pathname}_leer`;
    await admin`drop database if exists ${admin(leer.pathname.slice(1))} with (force)`;
    await admin`create database ${admin(leer.pathname.slice(1))}`;
  }, 60_000);

  afterAll(async () => {
    if (leer) await admin`drop database if exists ${admin(leer.pathname.slice(1))} with (force)`;
    await admin?.end();
  });

  it("migriert und legt die Testdaten an", async () => {
    const lauf = spawnSync("bun", ["src/server/testdaten/cli.ts"], {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
      env: { ...process.env, DATABASE_URL: leer.toString(), MIGRATION_DATABASE_URL: "" },
      encoding: "utf8",
    });
    expect(lauf.stderr).not.toContain("schon ein Konto");
    expect(lauf.status).toBe(0);
    const sql = testClient(leer.toString());
    try {
      expect(await sql`select email from "user"`).toEqual([{ email: "max@example.com" }]);
    } finally {
      await sql.end();
    }
  }, 60_000);
});
