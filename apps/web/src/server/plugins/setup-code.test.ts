import type { Server, Socket } from "node:net";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { appLockPid, slowHandshakeProxy, viaProxy } from "../test-app-lock.ts";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";

const target = vi.hoisted(() => ({ url: "" }));
vi.mock("../db/index.ts", () => ({ db: {}, schema: {} }));
vi.mock("../env.ts", () => ({ env: () => ({ DATABASE_URL: target.url }) }));
vi.mock("../sso-policy.ts", () => ({ ssoOnly: () => true }));
vi.mock("../setup-code.ts", () => ({ announceSetupCode: async () => {} }));
// Nur die Prüfung der Betriebsart fällt weg (sie bräuchte den Pool); die App-Sperre ist die echte aus sso-mode.ts
vi.mock("../sso-mode.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sso-mode.ts")>()),
  modeStartupProblem: async () => null,
}));

type Hook = () => unknown;

describe.skipIf(!testDatabaseUrl)("Startprüfung und Herunterfahren (Postgres)", () => {
  let database: postgres.Sql;
  let proxy: Server;
  const sockets: Socket[] = [];
  let firstConnection!: Promise<void>;

  beforeAll(async () => {
    database = await setupTestDb();
    let accepted!: () => void;
    firstConnection = new Promise((resolve) => (accepted = resolve));
    proxy = await slowHandshakeProxy(new URL(testDatabaseUrl!), sockets, () => accepted());
    target.url = viaProxy(testDatabaseUrl!, proxy);
  }, 60_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((r) => proxy?.close(r));
    await database?.end();
  });

  // Nitro wartet nicht auf Plugins: SIGTERM kann kommen, während der erste Erwerb der App-Sperre noch auf seine
  // Verbindung wartet. Ein erst danach angemeldeter close-Hook liefe nie, und die reservierte Verbindung hielte den
  // Prozess bis zum SIGKILL am Leben (#3429).
  it("gibt die Sperre frei, wenn SIGTERM während ihres ersten Erwerbs kommt", async () => {
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const closeHooks: Hook[] = [];
    const nitroApp = { hooks: { hook: (name: string, hook: Hook) => name === "close" && closeHooks.push(hook) } };
    const { default: plugin } = await import("./setup-code.ts");
    const started = (plugin as unknown as (app: unknown) => Promise<void>)(nitroApp);
    const registeredLate: Hook[] = [];
    try {
      await firstConnection;
      // SIGTERM: Nitro ruft die bis dahin angemeldeten close-Hooks
      const before = closeHooks.length;
      for (const hook of closeHooks.slice()) await hook();
      await started;
      registeredLate.push(...closeHooks.slice(before));
      expect(await appLockPid(database)).toBeNull();
      const name = new URL(testDatabaseUrl!).pathname.slice(1);
      await expect
        .poll(async () => (await database`select pid from pg_stat_activity where datname = ${name} and pid <> pg_backend_pid()`).length, {
          timeout: 6_000,
        })
        .toBe(0);
    } finally {
      for (const hook of registeredLate) await hook();
    }
  }, 20_000);
});
