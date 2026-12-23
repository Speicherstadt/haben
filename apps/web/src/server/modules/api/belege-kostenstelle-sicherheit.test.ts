import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => false,
}));

/** Kleinste Datei, die Haben als JPEG erkennt; das letzte Byte macht jede Datei einzigartig */
const jpeg = (marker: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 3, 5, 9, marker]);

/*
 * Angriffe über die Kostenstelle beim Hochladen (#3501), aus der Sicherheitsprüfung: Rechte, Reste nach einer Ablehnung,
 * vorhandene Belege, gleichzeitige Anfragen, Einschleusen, Protokoll und die leere Position.
 */
describe.skipIf(!testDatabaseUrl)("Angriffe auf kost1/kost2 bei POST /belege (#3501, Postgres)", () => {
  let api: typeof import("./index.ts");
  let apiDocuments: typeof import("./documents.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  let storage: typeof import("../../storage.ts");
  let sql: postgres.Sql;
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
    storage = await import("../../storage.ts");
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
    )`truncate mcp_calls, mcp_tokens, cost_centers, journal_lines, journal_entries, document_splits, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, kontenrahmen) values (1, 'Testfirma', 'SKR03')`;
    await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "KFZ_A", name: "Transporter A" });
    await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "KFZ_B", name: "Transporter B" });
    await kostenstellen.createCostCenter(actor, { dimension: "kost2", code: "NORD", name: "Filiale Nord" });
  });

  type Json = Record<string, unknown> & { id: string; version: string; lines: unknown[] };

  async function token(scopes: import("../mcp/index.ts").TokenScope[]) {
    await mcp.setMcpEnabled(actor, true);
    return (await mcp.createMcpToken({ name: "Scanner: Flur", days: 30, scopes }, new Date(), actor)).token;
  }

  async function send(t: string, method: string, path: string, body?: BodyInit) {
    const headers = { Authorization: `Bearer ${t}`, ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}) };
    const response = await api.handleApiRequest(new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body }));
    return { status: response.status, json: (await response.json()) as Json };
  }

  function form(datei: Uint8Array<ArrayBuffer>, fields: [string, string | File][] = [], filename = "beleg.jpg") {
    const data = new FormData();
    data.append("datei", new File([datei], filename));
    for (const [name, value] of fields) data.append(name, value);
    return data;
  }
  const upload = (t: string, datei: Uint8Array<ArrayBuffer>, fields: Record<string, string> = {}) =>
    send(t, "POST", "/belege", form(datei, Object.entries(fields)));

  /** Alles, was ein abgelehnter Upload nicht hinterlassen darf */
  const spuren = async () => {
    const [row] = await sql`select
      (select count(*)::int from documents) as belege,
      (select count(*)::int from document_splits) as positionen,
      (select count(*)::int from document_amounts) as betraege,
      (select count(*)::int from journal_entries) as buchungen,
      (select count(*)::int from webhook_deliveries) as meldungen,
      (select count(*)::int from audit_log where table_name in ('documents', 'document_splits', 'document_amounts')) as protokoll`;
    return { ...row };
  };
  const stand = async () => ({
    belege: (await sql`select * from documents order by id`).map((r) => ({ ...r })),
    positionen: (await sql`select * from document_splits order by document_id, position`).map((r) => ({ ...r })),
  });
  const gespeichert = (bytes: Uint8Array) => storage.loadFile(storage.sha256Of(bytes));

  it("lehnt Tokens ohne belege:anlegen ab, auch belege:bearbeiten und belege:buchen", async () => {
    for (const scope of ["belege:lesen", "belege:bearbeiten", "belege:buchen"] as const) {
      const { status } = await upload(await token([scope]), jpeg(1), { kost1: "KFZ_A" });
      expect(status, scope).toBe(403);
    }
    expect((await spuren()).belege).toBe(0);
  });

  it("422 hinterlässt weder Datei noch Datensatz, Protokoll oder verbrauchte Referenz", async () => {
    const t = await token(["belege:anlegen"]);
    const vorher = await spuren();
    const referenz = { externalSource: "scanner", externalId: "A-1" };
    const faelle: Record<string, string>[] = [{ kost1: "GIBT_ES_NICHT" }, { kost1: "KFZ_A", kost2: "GIBT_ES_NICHT" }];
    for (const kost of faelle) {
      expect((await upload(t, jpeg(2), { ...referenz, ...kost })).status).toBe(422);
    }
    expect(await spuren()).toEqual(vorher);
    await expect(gespeichert(jpeg(2))).rejects.toThrow();
    expect((await upload(t, jpeg(2), { ...referenz, kost1: "KFZ_A" })).status).toBe(201);
  });

  it("ändert an einem vorhandenen Beleg nichts: andere Kostenstelle, Referenz oder Datei", async () => {
    const t = await token(["belege:anlegen"]);
    const referenz = { externalSource: "scanner", externalId: "A-2" };
    expect((await upload(t, jpeg(3), { ...referenz, kost1: "KFZ_A" })).status).toBe(201);
    expect((await upload(t, jpeg(4))).status).toBe(201); // ohne Kostenstelle
    await belege.uploadDocument(actor, { bytes: jpeg(5), filename: "aus-haben.jpg" });
    const vorher = { ...(await stand()), ...(await spuren()) };

    expect((await upload(t, jpeg(3), { ...referenz, kost1: "KFZ_B" })).status).toBe(200);
    expect((await upload(t, jpeg(6), { ...referenz, kost1: "KFZ_B" })).status).toBe(200); // andere Datei, gleiche Referenz
    expect((await upload(t, jpeg(3), { kost1: "KFZ_B" })).status).toBe(200); // ohne Referenz
    expect((await upload(t, jpeg(3), { externalSource: "x", externalId: "1", kost1: "KFZ_B" })).status).toBe(409);
    expect((await upload(t, jpeg(4), { kost1: "KFZ_B" })).status).toBe(200);
    expect((await upload(t, jpeg(5), { kost1: "KFZ_B" })).status).toBe(200);
    expect({ ...(await stand()), ...(await spuren()) }).toEqual(vorher);
    await expect(gespeichert(jpeg(6))).rejects.toThrow();
  });

  it("gleichzeitig dieselbe Datei mit verschiedenen Kostenstellen: ein Beleg, eine Position, eine Kostenstelle", async () => {
    const t = await token(["belege:anlegen"]);
    const antworten = await Promise.all(["KFZ_A", "KFZ_B", "KFZ_A", "KFZ_B", "KFZ_A", "KFZ_B"].map((kost1) => upload(t, jpeg(7), { kost1 })));
    expect(antworten.map((a) => a.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(await spuren()).toMatchObject({ belege: 1, positionen: 1 });
  });

  it("nimmt nur eine Zeichenkette je Feld; Einschleusen und fremde Felder setzen nichts", async () => {
    const t = await token(["belege:anlegen"]);
    const post = async (datei: number, fields: [string, string | File][]) => (await send(t, "POST", "/belege", form(jpeg(datei), fields))).status;
    expect(
      await post(10, [
        ["kost1", "KFZ_A"],
        ["kost1", "KFZ_B"],
      ]),
    ).toBe(400);
    expect(await post(10, [["kost1", new File(["KFZ_A"], "k.txt")]])).toBe(400);
    expect(await post(10, [["kost1", "X".repeat(100_000)]])).toBe(400);
    for (const code of ["KFZ_A' or '1'='1", "KFZ%", "KFZ\uFF3FA", "KFZ_A\u0000", "kfz_a", "KFZ_A;NORD"]) {
      expect(await post(10, [["kost1", code]]), JSON.stringify(code)).toBe(422);
    }
    const json = await send(t, "POST", "/belege", JSON.stringify({ datei: "x", kost1: "KFZ_A" }));
    expect(json.status).toBe(415);
    expect((await spuren()).belege).toBe(0);

    const [kfz] = await sql`select id from cost_centers where code = 'KFZ_A'`;
    // Das Schema ist strikt: IDs, Positionen oder Status am Parser vorbei gibt es nicht
    for (const feld of [
      ["kost1Id", kfz!.id],
      ["positions", "[]"],
      ["status", "gebucht"],
    ] as [string, string][])
      expect(await post(11, [feld]), feld[0]).toBe(400);
    // Die Query zählt nicht
    const antwort = await send(t, "POST", "/belege?kost1=KFZ_A", form(jpeg(11)));
    expect(antwort.status).toBe(201);
    expect(antwort.json).toMatchObject({ status: "neu", lines: [] });
  });

  it("das Änderungsprotokoll schreibt Beleg und Kostenstelle dem Token zu", async () => {
    const t = await token(["belege:anlegen"]);
    expect((await upload(t, jpeg(12), { kost1: "KFZ_A", kost2: "NORD" })).status).toBe(201);
    const [{ id }] = (await sql`select id from mcp_tokens`) as unknown as [{ id: string }];
    const eintraege = await sql`select table_name, action, actor, new_value from audit_log
      where table_name in ('documents', 'document_splits') and row_id in (select id::text from documents union select id::text from document_splits)`;
    expect(eintraege.map((e) => `${e.table_name}:${e.action}`).sort()).toEqual(["document_splits:INSERT", "documents:INSERT"]);
    expect(new Set(eintraege.map((e) => e.actor))).toEqual(new Set([`api:${id}:Scanner: Flur`]));
    expect(eintraege.find((e) => e.table_name === "document_splits")!.new_value).toMatchObject({ kost1_id: expect.any(String), kost2_id: expect.any(String) });
  });

  it("die leere Position lässt sich weder buchen noch ersetzen noch verdoppeln", async () => {
    const t = await token(["belege:anlegen", "belege:bearbeiten", "belege:buchen"]);
    const { json } = await upload(t, jpeg(13), { kost1: "KFZ_A" });
    const id = json.id as string;
    const buchen = async (version: string) => (await send(t, "POST", `/belege/${id}/buchen`, JSON.stringify({ version }))).status;
    expect(await buchen(json.version)).toBe(422);

    let version = json.version as string;
    for (const felder of [{ supplierName: "Muster GmbH", documentDate: "2026-09-29", invoiceNumber: "R-1" }, { reverseCharge: "eu" }, { payment: "privat" }]) {
      const patch = await send(t, "PATCH", `/belege/${id}`, JSON.stringify({ version, ...felder }));
      expect(patch.status, JSON.stringify(felder)).toBe(200);
      version = patch.json.version;
      expect(patch.json.lines).toMatchObject([{ category: null, net: 0, tax: 0, costCenters: { kost1: "KFZ_A", kost2: null } }]);
      expect(patch.json.amounts).toEqual([]);
    }
    for (const body of [{ lines: [{ category: "kfzBetrieb", taxRate: 1900, net: 100 }] }, { lines: [] }, { amounts: [{ taxRate: 1900, tax: 100 }] }]) {
      const patch = await send(t, "PATCH", `/belege/${id}`, JSON.stringify({ version, ...body }));
      expect([400, 422], JSON.stringify(body)).toContain(patch.status);
    }
    expect(await buchen(version)).toBe(422);
    await expect(belege.bookDocument(actor, id)).rejects.toThrow();
    expect(await spuren()).toMatchObject({ belege: 1, positionen: 1, betraege: 0, buchungen: 0 });
  });

  it("die Kostenstellen eines Belegs liest nur, wer Belege lesen darf", async () => {
    const { json } = await upload(await token(["belege:anlegen"]), jpeg(14), { kost1: "KFZ_A" });
    for (const scope of ["uebersicht:lesen", "rechnungen:lesen", "anlagen:lesen"] as const) {
      expect((await send(await token([scope]), "GET", `/belege/${json.id}`)).status, scope).toBe(403);
    }
  });
});
