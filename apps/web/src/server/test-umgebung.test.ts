import { sql } from "drizzle-orm";
import type postgres from "postgres";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "./db/index.ts";
import { setupTestDb } from "./test-db.ts";
import { databaseName, setTestEnv, testDatabaseUrl } from "./test-umgebung.ts";

const FREMD = "postgres://haben:haben@localhost:5432/echte_daten";

describe("Umgebung der Tests", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("ersetzt eine DATABASE_URL aus der Umgebung", () => {
    vi.stubEnv("DATABASE_URL", FREMD);
    setTestEnv();
    expect(process.env.DATABASE_URL).not.toBe(FREMD);
  });

  it("zeigt ohne TEST_DATABASE_URL auf eine Adresse, unter der keine Datenbank läuft", async () => {
    vi.stubEnv("TEST_DATABASE_URL", undefined);
    vi.stubEnv("DATABASE_URL", FREMD);
    vi.resetModules();
    const ohne = await import("./test-umgebung.ts");
    ohne.setTestEnv();
    expect(ohne.testDatabaseUrl).toBeUndefined();
    expect(new URL(process.env.DATABASE_URL!).host).toBe("127.0.0.1:1");
  });

  // belegtexte.test.ts schrieb so in die Datenbank aus DATABASE_URL, im Dev-Container die Entwicklungsdatenbank
  it.skipIf(!testDatabaseUrl)("verbindet ein statisch importiertes db mit der Datenbank des Workers", async () => {
    const client: postgres.Sql = await setupTestDb();
    try {
      expect(await db.execute(sql`select current_database() as name`)).toEqual([{ name: databaseName(testDatabaseUrl!) }]);
    } finally {
      await client.end();
    }
  });
});
