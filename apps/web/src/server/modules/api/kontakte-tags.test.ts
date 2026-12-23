import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Tags der Kontakte über die REST-API (#2377): tags in Ausgabe, POST und PATCH, dazu GET /tags */

describe.skipIf(!testDatabaseUrl)("REST-API: Tags der Kontakte (Postgres, #2377)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;

  async function call(method: string, path: string, body?: object, mit = token) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${mit}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  }

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, contact_tags, tags, contact_versions, contacts, company cascade`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:lesen", "kontakte:schreiben"];
    token = (await mcp.createMcpToken({ name: "Tags", days: 30, scopes }, new Date(), actor)).token;
  });

  it("legt Tags mit dem Kontakt an, nennt sie überall und ersetzt sie nur, wenn PATCH tags nennt", async () => {
    const created = await call("POST", "/kontakte", { name: "Nordwerk GmbH", tags: ["Stammkunde", " hamburg ", "Hamburg"] });
    expect(created.status).toBe(201);
    expect(created.body.tags).toEqual(["hamburg", "Stammkunde"]);

    const ohne = await call("POST", "/kontakte", { name: "Anna Muster" });
    expect(ohne.body.tags).toEqual([]);

    expect((await call("GET", `/kontakte/${created.body.id}`)).body.tags).toEqual(["hamburg", "Stammkunde"]);
    const liste = await call("GET", "/kontakte");
    expect(Object.fromEntries(liste.body.data.map((k: { name: string; tags: string[] }) => [k.name, k.tags]))).toEqual({
      "Anna Muster": [],
      "Nordwerk GmbH": ["hamburg", "Stammkunde"],
    });

    // Ein PATCH ohne tags lässt sie stehen
    const umbenannt = await call("PATCH", `/kontakte/${created.body.id}`, { name: "Nordwerk AG" });
    expect(umbenannt.status).toBe(200);
    expect(umbenannt.body.tags).toEqual(["hamburg", "Stammkunde"]);

    // Ein bestehender Tag wird über den Namen ohne Groß- und Kleinschreibung gefunden, kein zweiter angelegt
    const ersetzt = await call("PATCH", `/kontakte/${created.body.id}`, { tags: ["STAMMKUNDE", "Messe 2026"] });
    expect(ersetzt.body.tags).toEqual(["Messe 2026", "Stammkunde"]);

    const tags = await call("GET", "/tags");
    expect(tags.status).toBe(200);
    expect(tags.body.data.map(({ name, uses }: { name: string; uses: number }) => [name, uses])).toEqual([
      ["hamburg", 0],
      ["Messe 2026", 1],
      ["Stammkunde", 1],
    ]);

    expect((await call("PATCH", `/kontakte/${created.body.id}`, { tags: [] })).body.tags).toEqual([]);
  });

  it("lehnt ungültige Namen mit 422 ab und verlangt für GET /tags das Recht kontakte:lesen", async () => {
    const komma = await call("POST", "/kontakte", { name: "Komma GmbH", tags: ["Hamburg, Altona"] });
    expect(komma.status).toBe(422);
    expect(komma.body.error.message).toContain("Komma");
    const lang = await call("POST", "/kontakte", { name: "Lang GmbH", tags: ["x".repeat(41)] });
    expect(lang.status).toBe(422);
    expect((await call("GET", "/kontakte")).body.total).toBe(0);

    const fremd = (await mcp.createMcpToken({ name: "Belege", days: 30, scopes: ["belege:lesen"] }, new Date(), actor)).token;
    expect((await call("GET", "/tags", undefined, fremd)).status).toBe(403);
  });
});
