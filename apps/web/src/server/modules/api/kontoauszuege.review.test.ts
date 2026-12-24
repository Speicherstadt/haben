import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review #3955: Eingaben an POST /api/v1/kontoauszuege, die kontoauszuege.test.ts nicht erreicht. Ungültige Angaben
 * ergeben nach docs/api-kontoauszuege.md und der OpenAPI-Beschreibung 400 mit dem Feld, nie 500. Erfundene Daten.
 */

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n% ${text}\n%%EOF\n`);

describe.skipIf(!testDatabaseUrl)("Review #3955: POST /api/v1/kontoauszuege (Postgres)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    bank = await import("../bank/index.ts");
  }, 120_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, bank_statement_cancellations, bank_statement_transactions, bank_statements, seals,
      bank_manual_entries, bank_neutralizations, allocations, import_sources, bank_transactions, bank_imports, psp_connections, bank_accounts,
      journal_lines, journal_entries, company, audit_log cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist')`;
    await mcp.setMcpEnabled(actor, true);
    await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE45 1203 0000 1234 5678 90" });
  }, 30_000);

  type Json = Record<string, unknown> & { error?: { code: string; message: string; issues?: { path: string; message: string }[] } };

  /** Formular wie von curl -F mit einem Token, das nur kontoauszuege:anlegen hat */
  async function upload(mehr: Record<string, string> = {}, filename = "Kontoauszug_2026_03.pdf") {
    const { token } = await mcp.createMcpToken({ name: "Ablage", days: 30, scopes: ["kontoauszuege:anlegen"] }, new Date(), actor);
    const form = new FormData();
    form.set("datei", new File([pdf("Auszug März")], filename));
    const felder = { iban: "DE45120300001234567890", periodFrom: "2026-03-01", periodTo: "2026-03-31", number: "3/2026", ...mehr };
    for (const [name, value] of Object.entries(felder)) form.set(name, value);
    const response = await api.handleApiRequest(
      new Request("http://localhost:3000/api/v1/kontoauszuege", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form }),
    );
    return { status: response.status, json: (await response.json()) as Json };
  }

  const auszuege = () => sql`select filename from bank_statements`;

  // ISO 8601 kennt das Jahr 0000, PostgreSQL nicht: date reicht von 4713 v. Chr. an, ein Jahr null gibt es dort nicht
  // (https://www.postgresql.org/docs/current/datatype-datetime.html). leistungen/service-entries.ts fängt dasselbe ab.
  it("Zeitraum im Jahr 0000: 400 am Feld statt 500, nichts angelegt", async () => {
    const antwort = await upload({ periodFrom: "0000-12-31" });
    expect([antwort.status, antwort.json.error?.code, antwort.json.error?.issues?.map((i) => i.path)]).toEqual([400, "validation_failed", ["periodFrom"]]);
    expect(await auszuege()).toHaveLength(0);
  });

  // Aus der Sicherheitsprüfung: Im Jahr 0001 nahm PostgreSQL den Auszug an, danach lud der Dialog seine Umsätze nicht mehr
  it("Zeitraum im Jahr 0001: 400 am Feld, nichts angelegt", async () => {
    const antwort = await upload({ periodFrom: "0001-01-01", periodTo: "0001-01-31" });
    expect([antwort.status, antwort.json.error?.issues?.map((i) => i.path)]).toEqual([400, ["periodFrom", "periodTo"]]);
    expect(await auszuege()).toHaveLength(0);
  });

  // PostgreSQL nimmt in text kein NUL an; ohne Prüfung ergab das 500, bei der Nummer mit einer verwaisten Datei im Speicher
  it.each([
    ["number", "3\u00002026"],
    ["iban", "DE45120300001234567890\u0000"],
  ])("NUL in %s: 400 am Feld statt 500, nichts angelegt", async (feld, wert) => {
    const antwort = await upload({ [feld]: wert });
    expect([antwort.status, antwort.json.error?.code, antwort.json.error?.issues?.map((i) => i.path)]).toEqual([400, "validation_failed", [feld]]);
    expect(await auszuege()).toHaveLength(0);
  });

  // Gegenprobe: bleibt mit `filename: datei.name` statt `datei.name || "Kontoauszug"` in kontoauszuege.ts als einziger Test nicht grün
  it("Datei ohne Dateinamen im Formular: Entwurf mit dem Namen Kontoauszug", async () => {
    const antwort = await upload({}, "");
    expect([antwort.status, antwort.json.filename]).toEqual([201, "Kontoauszug"]);
    expect((await auszuege()).map((a) => a.filename)).toEqual(["Kontoauszug"]);
  });
});
