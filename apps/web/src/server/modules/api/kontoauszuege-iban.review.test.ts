import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review #3955, zweite Runde: Schreibweisen der IBAN an POST /api/v1/kontoauszuege. Die Seite api-kontoauszuege.md sagt
 * „mit oder ohne Leerzeichen“; normalizeIban (bank/accounts.ts) nimmt dafür jeden Leerraum heraus, und so legt auch der
 * Dialog unter Bank ein Konto an. Onlinebanking und PDFs setzen zwischen die Viererblöcke oft ein geschütztes Leerzeichen
 * (U+00A0, U+202F), Tabellen einen Tabulator. Erfundene Daten.
 */

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n% ${text}\n%%EOF\n`);
const BLOECKE = ["DE45", "1203", "0000", "1234", "5678", "90"];

describe.skipIf(!testDatabaseUrl)("Review #3955, Runde 2: IBAN an POST /api/v1/kontoauszuege (Postgres)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  let konto: string;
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
    // Das Konto selbst mit geschützten Leerzeichen angelegt, wie aus dem Onlinebanking in den Dialog kopiert
    konto = (await bank.createAccount(actor, { name: "Geschäftskonto", iban: BLOECKE.join("\u00a0") })).id;
  }, 30_000);

  type Json = Record<string, unknown> & { error?: { code: string; message: string; issues?: { path: string; message: string }[] } };

  async function upload(iban: string) {
    const { token } = await mcp.createMcpToken({ name: "Ablage", days: 30, scopes: ["kontoauszuege:anlegen"] }, new Date(), actor);
    const form = new FormData();
    form.set("datei", new File([pdf("Auszug März")], "Kontoauszug_2026_03.pdf"));
    for (const [name, value] of Object.entries({ iban, periodFrom: "2026-03-01", periodTo: "2026-03-31" })) form.set(name, value);
    const response = await api.handleApiRequest(
      new Request("http://localhost:3000/api/v1/kontoauszuege", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form }),
    );
    const json = (await response.json()) as Json;
    return [response.status, json.bankAccountId ?? json.error?.issues?.map((i) => `${i.path}: ${i.message}`)];
  }

  it.each([
    ["geschütztem Leerzeichen (U+00A0)", "\u00a0"],
    ["schmalem geschütztem Leerzeichen (U+202F)", "\u202f"],
    ["Tabulator", "\t"],
  ])("IBAN mit %s zwischen den Blöcken: findet das Konto wie mit Leerzeichen", async (_name, trenner) => {
    expect(await upload(BLOECKE.join(trenner))).toEqual([201, konto]);
  });

  it("leere IBAN: eine Meldung am Feld, nicht zusätzlich die zum Muster", async () => {
    expect(await upload(" ")).toEqual([400, ["iban: Zu klein: erwartet, dass string >=1 Zeichen hat"]]);
  });

  // Bleibt so: was kein Leerraum ist, findet kein Konto; NUL erreicht die Datenbank nicht (kontoauszuege.review.test.ts)
  it("klein geschrieben und mit Leerzeichen 201; Bindestriche und Nullbreite 400 am Feld", async () => {
    expect(await upload(BLOECKE.join(" ").toLowerCase())).toEqual([201, konto]);
    expect(await upload(BLOECKE.join("-"))).toEqual([400, ["iban: Die IBAN besteht aus Buchstaben und Ziffern."]]);
    expect(await upload(BLOECKE.join("\u200b"))).toEqual([400, ["iban: Die IBAN besteht aus Buchstaben und Ziffern."]]);
  });
});
