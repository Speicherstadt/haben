import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Angriffstests der Sicherheitsprüfung zu #3694 (Tags an Kontakten über die REST-API) */

describe.skipIf(!testDatabaseUrl)("Sicherheit: Tags über die REST-API (#3694)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "review-user";

  const tokenMit = async (scopes: Scope[]) => (await mcp.createMcpToken({ name: scopes.join("+"), days: 30, scopes }, new Date(), actor)).token;

  async function call(token: string, method: string, path: string, body?: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    const text = await response.text();
    return { status: response.status, text, body: text ? JSON.parse(text) : null };
  }

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Inhaberin', 'inhaberin@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, contact_tags, tags, contact_versions, contacts, company, audit_log cascade`;
    await mcp.setMcpEnabled(actor, true);
  });

  it("ein Token nur mit kontakte:lesen legt über PATCH keine Tags an und ändert keine", async () => {
    const schreiben = await tokenMit(["kontakte:lesen", "kontakte:schreiben"]);
    const kontakt = await call(schreiben, "POST", "/kontakte", { name: "Nordwerk", tags: ["Alt"] });
    expect(kontakt.status).toBe(201);
    const lesen = await tokenMit(["kontakte:lesen"]);
    const angriff = await call(lesen, "PATCH", `/kontakte/${kontakt.body.id}`, { tags: ["Neu"] });
    expect(angriff.status).toBe(403);
    const angelegt = await call(lesen, "POST", "/kontakte", { name: "Fremd", tags: ["Neu"] });
    expect(angelegt.status).toBe(403);
    expect((await sql`select name from tags order by name`).map((r) => r.name)).toEqual(["Alt"]);
  });

  it("ein Token ohne kontakte:lesen sieht weder Tags noch Tag-Namen am Kontakt", async () => {
    const schreiben = await tokenMit(["kontakte:lesen", "kontakte:schreiben"]);
    await call(schreiben, "POST", "/kontakte", { name: "Nordwerk", tags: ["Geheim"] });
    const fremd = await tokenMit(["belege:lesen", "rechnungen:lesen"]);
    for (const path of ["/tags", "/kontakte"]) {
      const antwort = await call(fremd, "GET", path);
      expect(antwort.status).toBe(403);
      expect(antwort.text).not.toContain("Geheim");
    }
  });

  it("begrenzt Zahl und Länge der Tags vor jeder Arbeit an der Datenbank", async () => {
    const token = await tokenMit(["kontakte:lesen", "kontakte:schreiben"]);
    const viele = await call(token, "POST", "/kontakte", { name: "Viele", tags: Array.from({ length: 101 }, (_, i) => `T${i}`) });
    expect(viele.status).toBeGreaterThanOrEqual(400);
    expect(viele.status).toBeLessThan(500);
    // 201 Zeichen, die nach dem Angleichen kurz wären, scheitern schon an Zod
    const lang = await call(token, "POST", "/kontakte", { name: "Lang", tags: [`a${" ".repeat(199)}b`] });
    expect(lang.status).toBeGreaterThanOrEqual(400);
    expect(lang.status).toBeLessThan(500);
    expect((await sql`select count(*)::int as n from tags`)[0]!.n).toBe(0);
  });

  // Kein Befund: Ein Nullbyte gibt 500 (Postgres lehnt 0x00 ab), wie schon im Namen des Kontakts auf main; die Antwort
  // verrät nichts, die Transaktion rollt zurück. Geprüft wird nur, dass nichts aus der Datenbank nach außen dringt.
  it("ein Nullbyte im Tag verrät keine Details der Datenbank und legt nichts an", async () => {
    const token = await tokenMit(["kontakte:lesen", "kontakte:schreiben"]);
    const antwort = await call(token, "POST", "/kontakte", { name: "Null", tags: ["a\u0000b"] });
    expect(antwort.text).not.toMatch(/0x00|invalid byte|UTF8|postgres|select/i);
    expect((await sql`select count(*)::int as n from contacts`)[0]!.n).toBe(0);
  });

  it("schreibt Anlegen von Tags und Zuordnungen über die API mit dem Akteur des Tokens ins Protokoll", async () => {
    const token = await tokenMit(["kontakte:lesen", "kontakte:schreiben"]);
    const kontakt = await call(token, "POST", "/kontakte", { name: "Nordwerk", tags: ["A"] });
    await call(token, "PATCH", `/kontakte/${kontakt.body.id}`, { tags: ["B"] });
    const zeilen = await sql<{ table_name: string; action: string; actor: string | null }[]>`
      select table_name, action, actor from audit_log where table_name in ('tags', 'contact_tags') order by id`;
    expect(zeilen.map((z) => [z.table_name, z.action])).toEqual([
      ["tags", "INSERT"],
      ["contact_tags", "INSERT"],
      ["tags", "INSERT"],
      ["contact_tags", "DELETE"],
      ["contact_tags", "INSERT"],
    ]);
    // Akteur der API ist „api:<Token-ID>:<Name>“, für alle Zeilen derselbe, wie am Kontakt
    const kontaktAkteure = await sql`select distinct actor from audit_log where table_name = 'contacts'`;
    expect([...new Set(zeilen.map((z) => z.actor))]).toEqual(kontaktAkteure.map((r) => r.actor));
    expect(zeilen[0]!.actor).toMatch(/^api:/);
  });

  it("Formelzeichen am Anfang eines Tags landen im CSV nicht als Formel", async () => {
    const { csvField } = await import("../archiv/csv.ts");
    const { sortTags } = await import("@haben/core");
    for (const boese of ['=HYPERLINK("https://example.org")', "+1+1", "@SUM(A1)", "-2+3"]) {
      const namen = sortTags([
        { id: "1", name: boese },
        { id: "2", name: "Messe" },
      ]).map((t) => t.name);
      expect(csvField(namen.join(", ")).replace(/^"/, "")).not.toMatch(/^[=+@-]/);
    }
  });
});
