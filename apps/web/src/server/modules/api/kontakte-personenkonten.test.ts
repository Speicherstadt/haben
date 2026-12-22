import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* DATEV-Personenkonten über die REST-API (#1439): dieselben Prüfungen wie im Kontaktformular, auch beim Anlegen von Kunden */

describe.skipIf(!testDatabaseUrl)("REST-API: DATEV-Personenkonten der Kontakte (Postgres, #1439)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;

  async function call(method: string, path: string, body?: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  }
  const nummern = () => sql`select name, debitor_nr, kreditor_nr from contacts order by name`;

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
    await leeren(sql)`truncate mcp_calls, mcp_tokens, reserved_ledger_accounts, contact_versions, contacts, company cascade`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:schreiben"];
    token = (await mcp.createMcpToken({ name: "Personenkonten", days: 30, scopes }, new Date(), actor)).token;
  });

  it("legt einen Kunden mit Debitor an und lehnt dieselbe Nummer am nächsten mit dem Namen des ersten ab", async () => {
    expect((await call("POST", "/kontakte", { name: "Erster Kunde", debitorNr: 10042 })).status).toBe(201);
    const doppelt = await call("POST", "/kontakte", { name: "Zweiter Kunde", debitorNr: 10042 });
    expect(doppelt).toMatchObject({ status: 422, body: { error: { code: "unprocessable", message: "Debitor 10042 hat schon „Erster Kunde“." } } });
    // Ohne Nummer geht das Anlegen wie zuvor; die Nummer vergibt dann das Formular oder der erste Export
    const ohne = await call("POST", "/kontakte", { name: "Zweiter Kunde" });
    expect(ohne.status).toBe(201);
    expect(await call("PATCH", `/kontakte/${ohne.body.id}`, { debitorNr: 10042 })).toMatchObject({
      status: 422,
      body: { error: { message: "Debitor 10042 hat schon „Erster Kunde“." } },
    });
    expect(await nummern()).toEqual([
      { name: "Erster Kunde", debitor_nr: 10042, kreditor_nr: null },
      { name: "Zweiter Kunde", debitor_nr: null, kreditor_nr: null },
    ]);
  });

  it("gibt den Sammelkreditor des DATEV-Exports keinem Lieferanten", async () => {
    await sql`insert into reserved_ledger_accounts (role, number, source) values ('kreditor', 70000, 'sammelkreditor')`;
    expect(await call("POST", "/kontakte", { name: "Papier GmbH", isCustomer: false, isSupplier: true, kreditorNr: 70000 })).toMatchObject({
      status: 422,
      body: { error: { message: "Kreditor 70000 ist freigehalten: Sie ist oder war der Sammelkreditor des DATEV-Exports." } },
    });
  });

  it("lässt vorhandene Nummern stehen, wenn ein PATCH nur andere Felder oder die Rolle ändert", async () => {
    const { body } = await call("POST", "/kontakte", { name: "Tonwerk GmbH", isCustomer: true, isSupplier: true, debitorNr: 10001, kreditorNr: 70001 });
    expect((await call("PATCH", `/kontakte/${body.id}`, { isCustomer: false, ort: "Berlin" })).status).toBe(200);
    expect(await nummern()).toEqual([{ name: "Tonwerk GmbH", debitor_nr: 10001, kreditor_nr: 70001 }]);
  });
});
