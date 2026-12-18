import { readFileSync } from "node:fs";
import type { Server, Socket } from "node:net";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APP_RUNNING_LOCK } from "./db/app-lock.ts";
import { appLockPid, slowHandshakeProxy, viaProxy } from "./test-app-lock.ts";
import { setupTestDb, testDatabaseUrl } from "./test-db.ts";

const target = vi.hoisted(() => ({ url: "" }));
vi.mock("./db/index.ts", () => ({ db: {}, schema: {} }));
vi.mock("./env.ts", () => ({ env: () => ({ DATABASE_URL: target.url }) }));

/** Was die Middleware mit einer Anfrage macht, sobald das feststeht: undefined reicht sie an die Route weiter */
async function serve(): Promise<Response | undefined> {
  const { default: middleware } = await import("./app-lock-middleware.ts");
  return (await middleware({} as never)) as Response | undefined;
}

/** Ob die Sitzung der App gerade auf die Sperre wartet, weil jemand anderes sie exklusiv hält */
async function appLockWaiting(database: postgres.Sql): Promise<boolean> {
  const [row] = await database<{ waiting: boolean }[]>`
    select exists (select 1 from pg_locks where locktype = 'advisory' and not granted and mode = 'ShareLock'
      and objid = ${APP_RUNNING_LOCK % 2 ** 32}::oid and objsubid = 1) as waiting`;
  return row!.waiting;
}

/**
 * Hält die Sperre exklusiv wie `sso-uebernahme.ts` und `local-owner.ts`: mit pg_try_advisory_xact_lock in einer
 * Transaktion, bis `commit` sie beendet
 */
async function commandHoldingLock(url: string) {
  const command = postgres(url, { max: 1 });
  let commit!: () => void;
  const done = new Promise<void>((resolve) => (commit = resolve));
  let taken!: (free: boolean) => void;
  const lockTaken = new Promise<boolean>((resolve) => (taken = resolve));
  const transaction = command.begin(async (tx) => {
    const [lock] = await tx<{ free: boolean }[]>`select pg_try_advisory_xact_lock(${APP_RUNNING_LOCK}) as free`;
    taken(lock!.free);
    await done;
  });
  expect(await lockTaken).toBe(true);
  return {
    async commit() {
      commit();
      await transaction;
    },
    async end() {
      commit();
      await transaction.catch(() => {});
      await command.end();
    },
  };
}

// Nitro wartet nicht auf Plugins und bedient Anfragen, bevor plugins/setup-code.ts die Sperre der laufenden App hält.
// In diesem Fenster kamen SSO-Übernahme und Wiederherstellung des lokalen Inhabers an der Sperre vorbei, obwohl die App
// schon Anmeldungen annahm (#3433).
describe.skipIf(!testDatabaseUrl)("Anfragen warten auf die Sperre der laufenden App (Postgres)", () => {
  let database: postgres.Sql;
  let proxy: Server;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await setupTestDb();
    proxy = await slowHandshakeProxy(new URL(testDatabaseUrl!), sockets);
  }, 60_000);

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((r) => proxy?.close(r));
    await database?.end();
  });

  it("bedient eine Anfrage, die vor dem Erwerb ankommt, erst danach", async () => {
    target.url = viaProxy(testDatabaseUrl!, proxy);
    const { holdAppRunningLock } = await import("./sso-mode.ts");
    const lock = holdAppRunningLock();
    try {
      // Der Aufbau dauert HANDSHAKE_DELAY_MS: Wer nicht wartet, ist durch, bevor die Sperre steht
      const outcome = await serve().then(async (response) => ({ response, lockPid: await appLockPid(database) }));
      expect(outcome).toEqual({ response: undefined, lockPid: expect.any(Number) });
    } finally {
      await lock.release();
    }
  }, 15_000);

  it("bedient nichts, solange ein Befehl die Sperre exklusiv hält, und danach sofort", async () => {
    target.url = testDatabaseUrl!;
    const command = await commandHoldingLock(testDatabaseUrl!);
    const { holdAppRunningLock } = await import("./sso-mode.ts");
    const lock = holdAppRunningLock();
    try {
      let served = false;
      const request = serve().finally(() => (served = true));
      await expect.poll(() => appLockWaiting(database), { timeout: 5_000 }).toBe(true);
      await new Promise((r) => setTimeout(r, 200));
      expect(served).toBe(false);
      await command.commit();
      expect(await request).toBeUndefined();
      expect(await appLockPid(database)).not.toBeNull();
    } finally {
      await command.end();
      await lock.release();
    }
  }, 15_000);

  it("antwortet mit 503, wenn das Herunterfahren dem Erwerb zuvorkommt, und bricht ihn sofort ab", async () => {
    target.url = testDatabaseUrl!;
    const command = await commandHoldingLock(testDatabaseUrl!);
    const { holdAppRunningLock } = await import("./sso-mode.ts");
    const lock = holdAppRunningLock();
    try {
      const request = serve();
      await expect.poll(() => appLockWaiting(database), { timeout: 5_000 }).toBe(true);
      const start = Date.now();
      await lock.release();
      expect(Date.now() - start).toBeLessThan(1_000);
      expect((await request)?.status).toBe(503);
      await expect(lock.held).rejects.toThrow();
      expect(await serve().then((response) => response?.status)).toBe(503);
    } finally {
      await command.end();
      await lock.release();
    }
    expect(await appLockPid(database)).toBeNull();
  }, 15_000);

  it("antwortet mit 503, solange niemand die Sperre angefordert hat", async () => {
    expect((await serve())?.status).toBe(503);
  });
});

describe("Einbindung der Middleware (#3433)", () => {
  // Nitro liefert nur die Dateien aus public/ und /assets/** vorher aus (globale Middleware static); alles andere, auch
  // /api/health, durchläuft eine globale Middleware: ohne Methode, mit Route /** (nitro, isGlobalMiddleware)
  it("vite.config.ts meldet sie bei Nitro für alle Routen an, auch für /api/health", () => {
    const config = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
    expect(config).toMatch(/\{\s*route: "\/\*\*",\s*middleware: true,\s*handler: "\.\/src\/server\/app-lock-middleware\.ts"\s*\}/);
  });
});
