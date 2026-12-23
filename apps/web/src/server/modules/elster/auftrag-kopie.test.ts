import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Im Build liegen auftrag.ts und das Gateway in zwei Kopien; beide müssen denselben laufenden Auftrag sehen */
describe.skipIf(!testDatabaseUrl)("Auftrag über zwei Kopien des Moduls (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("eine zweite Kopie findet den laufenden Auftrag", async () => {
    const erste = await import("./auftrag.ts");
    vi.resetModules();
    const zweite = await import("./auftrag.ts");
    expect(zweite.starteAuftrag).not.toBe(erste.starteAuftrag);
    let gefunden: string | undefined;
    const { auftrag } = await erste.starteAuftrag({
      schluessel: "kopie",
      vorgang: "send",
      actor: "test-user",
      arbeit: async () => {
        gefunden = zweite.laufenderAuftrag();
      },
    });
    while ((await erste.auftragStand(auftrag)).status === "laeuft") await new Promise((resolve) => setTimeout(resolve, 10));
    expect(gefunden).toBe(auftrag);
  });
});
