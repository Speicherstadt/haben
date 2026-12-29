import { mkdtemp } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type postgres from "postgres";
import { FakeElsterClient } from "@haben/elster";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Datenschutzhinweise der Finanzverwaltung vor der Nutzung von ERiC (Postgres)", () => {
  let elster: typeof import("./elster.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    elster = await import("./elster.ts");
    await leeren(sql)`truncate company cascade`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("sperrt jeden ERiC-Aufruf bis zur Bestätigung und protokolliert sie", async () => {
    const inner = new FakeElsterClient();
    const client = elster.mitDatenschutzPruefung(inner, elster.requireElsterDatenschutz);
    // Eigenschaften ohne Aufruf reichen durch, z. B. die Kennung des simulierten Clients
    expect("isFake" in client && client.isFake).toBe(true);
    await expect(client.validate("<Elster/>")).rejects.toThrow(/Datenschutzhinweise/);
    expect((await elster.ericStatus()).datenschutzBestaetigt).toBeNull();

    await elster.confirmElsterDatenschutz("test-user");
    expect((await elster.ericStatus()).datenschutzBestaetigt).not.toBeNull();
    await expect(client.validate("<Elster/>")).resolves.toHaveProperty("ok");
    const [audit] = await sql`select actor from audit_log where table_name = 'company' order by id desc limit 1`;
    expect(audit?.actor).toBe("test-user");
  });
});

describe.skipIf(!testDatabaseUrl)("Download von ERiC (Postgres)", () => {
  it.each<[string, (antwort: ServerResponse) => void, string]>([
    [
      "beschädigten Antwort",
      (antwort) => void antwort.writeHead(200, { "content-encoding": "gzip" }).end("kein gzip"),
      "Antwort beschädigt, Proxy prüfen (ZlibError)",
    ],
    [
      "abgerissenen Verbindung",
      (antwort) => void antwort.writeHead(200, { "content-length": "300000000" }).write("PK", () => antwort.destroy()),
      "Verbindung abgebrochen, Firewall oder Proxy prüfen (ECONNRESET)",
    ],
  ])("nennt bei einer %s nur den Grund", async (_, antworten, message) => {
    const server = createServer((_anfrage, antwort) => antworten(antwort));
    await new Promise<void>((bereit) => server.listen(0, "127.0.0.1", bereit));
    const sql = await setupTestDb();
    vi.stubEnv("ERIC_HOME", "");
    vi.stubEnv("ERIC_DIR", await mkdtemp(join(tmpdir(), "eric-")));
    vi.stubEnv("ERIC_DOWNLOAD_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    vi.stubEnv("ERIC_WORKER_COMMAND", "unbenutzt");
    vi.resetModules();
    const { ericStatus, startEricInstall } = await import("./elster.ts");
    startEricInstall("45.2.6.0");
    await vi.waitFor(async () => expect((await ericStatus()).install).toMatchObject({ status: "fehler", message }), { timeout: 5000 });
    vi.unstubAllEnvs();
    server.close();
    await sql.end();
  });
});
