import { createConnection, createServer, type Server, type Socket } from "node:net";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APP_RUNNING_LOCK } from "./db/app-lock.ts";
import { setupTestDb, testDatabaseUrl } from "./test-db.ts";

const ziel = vi.hoisted(() => ({ url: "" }));
vi.mock("./db/index.ts", () => ({ db: {}, schema: {} }));
vi.mock("./env.ts", () => ({ env: () => ({ DATABASE_URL: ziel.url }) }));

/** So lange hält die Weiterleitung jede Antwort der Datenbank auf eine neue Verbindung zurück: länger als zwei Sekunden */
const AUFBAU_MS = 2_500;

/**
 * Weiterleitung zu PostgreSQL, bei der der Aufbau jeder Verbindung AUFBAU_MS dauert, wie auf einem ausgelasteten
 * Rechner. Danach geht alles ungebremst durch.
 */
function zaeherAufbau(datenbank: URL, sockets: Socket[]): Promise<Server> {
  const server = createServer((client) => {
    const start = Date.now();
    const db = createConnection({ host: datenbank.hostname, port: Number(datenbank.port || 5432) });
    sockets.push(client, db);
    client.on("data", (teil) => db.write(teil));
    db.on("data", (teil) => {
      const warten = start + AUFBAU_MS - Date.now();
      if (warten > 0) setTimeout(() => client.write(teil), warten);
      else client.write(teil);
    });
    client.on("error", () => db.destroy());
    db.on("error", () => client.destroy());
    client.on("close", () => db.end());
    db.on("close", () => client.end());
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Unter Last in der CI dauerte der Aufbau länger als die zwei Sekunden, die die Sperre zuließ: Die Startprüfung scheiterte,
// und der Server beendete sich gleich nach dem Start (#3429).
describe.skipIf(!testDatabaseUrl)("App-Sperre bei langsamem Aufbau der Verbindung (Postgres)", () => {
  let database: postgres.Sql;
  let proxy: Server;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await setupTestDb();
    proxy = await zaeherAufbau(new URL(testDatabaseUrl!), sockets);
    const adresse = proxy.address();
    if (!adresse || typeof adresse === "string") throw new Error("Weiterleitung ohne Port");
    ziel.url = Object.assign(new URL(testDatabaseUrl!), { hostname: "127.0.0.1", port: String(adresse.port) }).toString();
  }, 60_000);

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((r) => proxy?.close(r));
    await database?.end();
  });

  async function lockPid(): Promise<number | null> {
    const [lock] = await database<{ pid: number }[]>`
      select pid from pg_locks where locktype = 'advisory' and granted and mode = 'ShareLock'
      and database = (select oid from pg_database where datname = current_database())
      and classid = ${Math.floor(APP_RUNNING_LOCK / 2 ** 32)}::oid
      and objid = ${APP_RUNNING_LOCK % 2 ** 32}::oid and objsubid = 1`;
    return lock?.pid ?? null;
  }

  it("nimmt die Sperre beim Start, auch wenn der Aufbau länger als zwei Sekunden dauert", async () => {
    const { holdAppRunningLock } = await import("./sso-mode.ts");
    const release = await holdAppRunningLock();
    try {
      expect(await lockPid()).not.toBeNull();
    } finally {
      await release();
    }
  }, 15_000);

  // Derselbe Aufbau trifft die Versuche nach einem Abbruch: Mit zwei Sekunden scheiterte jeder, die Sperre käme nie wieder.
  it("nimmt sie nach einem Abbruch auch bei langsamem Aufbau neu", async () => {
    const { holdAppRunningLock } = await import("./sso-mode.ts");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const release = await holdAppRunningLock();
    try {
      const before = await lockPid();
      expect(before).not.toBeNull();
      await database`select pg_terminate_backend(${before})`;
      await expect.poll(lockPid, { timeout: 10_000, interval: 250 }).toSatisfy((pid: number | null) => pid !== null && pid !== before);
    } finally {
      await release();
      vi.restoreAllMocks();
    }
  }, 20_000);
});
