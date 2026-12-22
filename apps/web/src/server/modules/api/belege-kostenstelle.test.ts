import { computeInvoiceTotals } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExtractedFields } from "../belege/extraction.ts";

// Die KI wird nicht aufgerufen: ausgeschaltet, außer wo ein Test ihr feste Werte gibt
const ki = vi.hoisted(() => ({ available: false, fields: {} as Partial<ExtractedFields> }));
vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => ki.available,
  extractDocument: vi.fn(async () => ({
    extraction: { quelle: "test" },
    fields: {
      supplierName: "Tankstelle Beispiel GmbH",
      supplierUstId: "",
      invoiceNumber: "T-1",
      documentDate: "2026-09-29",
      dueDate: null,
      currency: "EUR",
      category: "kfzBetrieb",
      amounts: [
        { taxRate: 1900, net: 10_000, tax: 1_900 },
        { taxRate: 700, net: 1_000, tax: 70 },
      ],
      warnings: [],
      ...ki.fields,
    },
  })),
}));

/** Kleinste Datei, die Haben als JPEG erkennt; das letzte Byte macht jede Datei einzigartig */
const jpeg = (marker: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 3, 5, 1, marker]);

/*
 * Kostenstelle beim Hochladen über die REST-API vorbelegen (#3501): Bis zur Auslesung steht sie an einer leeren Position,
 * danach an jeder betrieblichen. Erfundene Lieferanten und Beträge.
 */
describe.skipIf(!testDatabaseUrl)("REST-API: Kostenstelle beim Hochladen eines Belegs (#3501, Postgres)", () => {
  let api: typeof import("./index.ts");
  let apiDocuments: typeof import("./documents.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  let sql: postgres.Sql;
  let kfz: string;
  let nord: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    apiDocuments = await import("./documents.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await apiDocuments?.drainDocumentBackgroundForTests();
    await sql?.end();
  });

  beforeEach(async () => {
    await apiDocuments.drainDocumentBackgroundForTests();
    ki.available = false;
    ki.fields = {};
    mcpServer.resetRateLimitForTests();
    await leeren(
      sql,
    )`truncate mcp_calls, mcp_tokens, cost_centers, journal_lines, journal_entries, document_splits, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, kontenrahmen) values (1, 'Testfirma', 'SKR03')`;
    kfz = await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "KFZ_A", name: "Transporter A" });
    nord = await kostenstellen.createCostCenter(actor, { dimension: "kost2", code: "NORD", name: "Filiale Nord" });
  });

  type Issue = { path: string; message: string };
  type Json = Record<string, unknown> & { id: string; version: string; error?: { code: string; message: string; issues?: Issue[] } };

  async function token(scopes: import("../mcp/index.ts").TokenScope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Belegerfassung", days: 30, scopes }, new Date(), actor)).token;
  }

  async function send(t: string, method: string, path: string, body?: BodyInit) {
    const json = typeof body === "string" ? { "Content-Type": "application/json" } : {};
    const request = new Request(`http://localhost:3000/api/v1${path}`, { method, headers: { Authorization: `Bearer ${t}`, ...json }, body });
    const response = await api.handleApiRequest(request);
    return { status: response.status, json: (await response.json()) as Json };
  }

  const gespeichert = async (id: string) =>
    (await sql`select category, net, kost1_id, kost2_id, parent_id is not null as anteil from document_splits where document_id = ${id} order by position`).map(
      (row) => ({ ...row }),
    );

  describe("leere Position bis zur Auslesung", () => {
    /** Ein ungelesener Beleg mit der Kostenstelle an einer leeren Position, wie ihn das Hochladen hinterlässt */
    async function vorbelegt(marker: number) {
      const { id } = await belege.uploadDocument(actor, { bytes: jpeg(marker), filename: `beleg-${marker}.jpg` });
      await sql`insert into document_splits (document_id, position, tax_rate, net, tax, kost1_id, kost2_id) values (${id}, 1, 1900, 0, 0, ${kfz}, ${nord})`;
      return id;
    }

    it("PATCH auf Kopffelder geht vor der Auslesung und lässt die Vorgabe stehen", async () => {
      const id = await vorbelegt(1);
      const t = await token(["belege:bearbeiten"]);
      const { version } = (await send(t, "GET", `/belege/${id}`)).json;
      const patch = await send(t, "PATCH", `/belege/${id}`, JSON.stringify({ version, supplierName: "Tankstelle Beispiel GmbH", documentDate: "2026-09-29" }));
      expect(patch.json.error).toBeUndefined();
      expect(patch.status).toBe(200);
      expect(patch.json).toMatchObject({ supplierName: "Tankstelle Beispiel GmbH", amounts: [], gross: 0 });
      expect(await gespeichert(id)).toEqual([{ category: null, net: 0, kost1_id: kfz, kost2_id: nord, anteil: false }]);
    });

    it("die KI-Auslesung übernimmt sie auf jede Position, auch beim erneuten Auslesen", async () => {
      const id = await vorbelegt(2);
      ki.available = true;
      const beide = { category: "kfzBetrieb", kost1_id: kfz, kost2_id: nord, anteil: false };
      await (await belege.reextractQueued(actor, id)).work;
      expect(await gespeichert(id)).toEqual([
        { ...beide, net: 10_000 },
        { ...beide, net: 1_000 },
      ]);
      ki.fields = {
        positionen: [
          { description: "Diesel", taxRate: 1900, net: 7_000 },
          { description: "Öl", taxRate: 1900, net: 3_000 },
        ],
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
      };
      await (await belege.reextractQueued(actor, id)).work;
      expect(await gespeichert(id)).toEqual([
        { ...beide, net: 7_000 },
        { ...beide, net: 3_000 },
      ]);
    });

    it("„Laut KI kein Beleg“ behält sie, und eine Notiz ändert an der Einschätzung nichts", async () => {
      const id = await vorbelegt(3);
      ki.available = true;
      ki.fields = { keinBeleg: true };
      await (await belege.reextractQueued(actor, id)).work;
      const leer = [{ category: null, net: 0, kost1_id: kfz, kost2_id: nord, anteil: false }];
      expect(await gespeichert(id)).toEqual(leer);
      const t = await token(["belege:bearbeiten"]);
      const { version } = (await send(t, "GET", `/belege/${id}`)).json;
      expect((await send(t, "PATCH", `/belege/${id}`, JSON.stringify({ version, note: "Vertrag" }))).status).toBe(200);
      const [doc] = await sql`select extraction ->> 'keinBeleg' as kein_beleg from documents where id = ${id}`;
      expect(doc!.kein_beleg).toBe("true");
      expect(await gespeichert(id)).toEqual(leer);
    });
  });
});
