import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Die KI wird nicht aufgerufen, sie liest hier immer dieselbe Telefonrechnung: 40,00 € netto zu 19 %
vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => true,
  extractDocument: async () => ({
    extraction: { quelle: "test" },
    fields: {
      ...{ supplierName: "Beispiel Telekom GmbH", supplierUstId: "", invoiceNumber: "T-1", documentDate: "2026-09-15", dueDate: null },
      ...{ currency: "EUR", category: "telefon", amounts: [{ taxRate: 1900, net: 4_000, tax: 760 }], warnings: [] },
    },
  }),
}));

/** Kleinste Datei, die Haben als JPEG erkennt; das letzte Byte macht jede Datei einzigartig */
const jpeg = (marker: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 3, 5, 7, marker]);

/*
 * Bei mehreren Betrieben (#484) entscheidet die KOST1 über den Vorsteuerabzug (§ 15 Abs. 4 UStG). Kommt sie vom Hochladen
 * über die REST-API (#3501), bucht Haben wie mit derselben Wahl in Haben: 7,60 € Vorsteuer mit Abzug, sonst 47,60 € Aufwand.
 */
describe.skipIf(!testDatabaseUrl)("Kostenstelle vom Hochladen bei mehreren Betrieben (#3501, Postgres)", () => {
  let api: typeof import("./index.ts");
  let apiDocuments: typeof import("./documents.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    apiDocuments = await import("./documents.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await apiDocuments?.drainDocumentBackgroundForTests();
    await sql?.end();
  });

  beforeEach(async () => {
    await apiDocuments.drainDocumentBackgroundForTests();
    mcpServer.resetRateLimitForTests();
    await leeren(
      sql,
    )`truncate mcp_calls, mcp_tokens, journal_lines, journal_entries, document_splits, document_amounts, documents, cost_centers, betriebe, company cascade`;
  });

  it.each([
    { kontenrahmen: "SKR03", kost1: "PV1", zeilen: ["1576 760 0", "1600 0 4760", "4920 4000 0"] },
    { kontenrahmen: "SKR03", kost1: "LEHRE", zeilen: ["1600 0 4760", "4920 4760 0"] },
    { kontenrahmen: "SKR04", kost1: "PV1", zeilen: ["1406 760 0", "3300 0 4760", "6805 4000 0"] },
    { kontenrahmen: "SKR04", kost1: "LEHRE", zeilen: ["3300 0 4760", "6805 4760 0"] },
  ])("$kontenrahmen: hochgeladen mit $kost1, ausgelesen und gebucht", async ({ kontenrahmen, kost1, zeilen }) => {
    await sql`insert into company (id, name, versteuerung, kontenrahmen, taetigkeit, einkunftsart, journal_ab)
      values (1, 'Testfirma', 'soll', ${kontenrahmen}, 'Photovoltaik', 'gewerbe', 2026)`;
    await kostenstellen.setBetriebe(actor, true);
    const [pv] = await kostenstellen.listBetriebe();
    const lehre = await kostenstellen.createBetrieb(actor, { name: "Lehrtätigkeit", einkunftsart: "selbstaendig", ohneVorsteuerabzug: true });
    await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "PV1", name: "Photovoltaik", betriebId: pv!.id });
    await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "LEHRE", name: "Lehrtätigkeit", betriebId: lehre });
    await mcp.setMcpEnabled(actor, true);
    const { token } = await mcp.createMcpToken({ name: "Belegerfassung", days: 30, scopes: ["belege:anlegen", "belege:buchen"] }, new Date(), actor);
    const send = async (method: string, path: string, body?: BodyInit) => {
      const headers = { Authorization: `Bearer ${token}`, ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}) };
      const response = await api.handleApiRequest(new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body }));
      return { status: response.status, json: (await response.json()) as { id: string; version: string } };
    };

    const form = new FormData();
    form.append("datei", new File([jpeg(1)], "telefon.jpg"));
    form.append("kost1", kost1);
    const { status, json } = await send("POST", "/belege", form);
    expect(status).toBe(201);
    await apiDocuments.drainDocumentBackgroundForTests();
    const { version } = (await send("GET", `/belege/${json.id}`)).json;
    expect(await send("POST", `/belege/${json.id}/buchen`, JSON.stringify({ version }))).toMatchObject({ status: 200 });

    const journal = await sql<{ zeile: string }[]>`select l.account || ' ' || l.debit || ' ' || l.credit as zeile
      from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${json.id} order by l.account`;
    expect(journal.map(({ zeile }) => zeile)).toEqual(zeilen);
  });
});
