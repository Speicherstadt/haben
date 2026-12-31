import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { ExtractedFields } from "../belege/extraction.ts";
import { invoiceDocument, ownSeller } from "../belege/own-invoice-fixtures.ts";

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

vi.mock("../../storage.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../storage.ts")>();
  return { ...original, storeFile: vi.fn(original.storeFile) };
});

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
  let schemas: typeof import("./belege-schemas.ts");
  let sql: postgres.Sql;
  let andere: postgres.Sql;
  let kfz: string;
  let nord: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    andere = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    apiDocuments = await import("./documents.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
    schemas = await import("./belege-schemas.ts");
  }, 30_000);

  afterAll(async () => {
    await apiDocuments?.drainDocumentBackgroundForTests();
    await andere?.end();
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
    const headers = { Authorization: `Bearer ${t}`, ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}) };
    const request = new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body });
    const response = await api.handleApiRequest(request);
    return { status: response.status, json: (await response.json()) as Json };
  }

  /** Beleg als multipart/form-data wie mit curl -F datei=@beleg.jpg -F kost1=KFZ_A */
  function upload(t: string, datei: Uint8Array<ArrayBuffer>, fields: Record<string, string> = {}, filename = "beleg.jpg") {
    const form = new FormData();
    form.append("datei", new File([datei], filename));
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    return send(t, "POST", "/belege", form);
  }

  /** Beleg mit Vorgabe hochladen und die Auslesung im Hintergrund abwarten */
  async function hochgeladen(t: string, datei: Uint8Array<ArrayBuffer>, fields: Record<string, string>) {
    const { status, json } = await upload(t, datei, fields);
    expect(status).toBe(201);
    await apiDocuments.drainDocumentBackgroundForTests();
    return (await send(t, "GET", `/belege/${json.id}`)).json;
  }

  const anzahl = async (tabelle: "documents" | "document_splits") => Number((await sql`select count(*)::int as n from ${sql(tabelle)}`)[0]!.n);
  const beide = { kost1: "KFZ_A", kost2: "NORD" };
  const ohne = { kost1: null, kost2: null };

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
      const zeile = { category: "kfzBetrieb", kost1_id: kfz, kost2_id: nord, anteil: false };
      await (await belege.reextractQueued(actor, id)).work;
      expect(await gespeichert(id)).toEqual([
        { ...zeile, net: 10_000 },
        { ...zeile, net: 1_000 },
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
        { ...zeile, net: 7_000 },
        { ...zeile, net: 3_000 },
      ]);
    });

    it("erneut ausgelesen bleibt nur, was alle betrieblichen Positionen gemeinsam haben", async () => {
      const id = await vorbelegt(4);
      ki.available = true;
      await (await belege.reextractQueued(actor, id)).work;
      await sql`update document_splits set kost2_id = null where document_id = ${id} and position = 2`;
      await (await belege.reextractQueued(actor, id)).work;
      expect(await gespeichert(id)).toMatchObject([
        { kost1_id: kfz, kost2_id: null },
        { kost1_id: kfz, kost2_id: null },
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

  describe("Hochladen mit kost1 und kost2", () => {
    it("ohne Auslesung steht die Vorgabe an einer leeren Position, der Beleg bleibt „Zu prüfen“", async () => {
      const t = await token(["belege:anlegen"]);
      const { status, json } = await upload(t, jpeg(10), { kost1: "KFZ_A", kost2: " NORD " });
      expect(status).toBe(201);
      expect(schemas.documentSchema.parse(json)).toMatchObject({
        status: "neu",
        booked: false,
        extractionStatus: "keine",
        gross: 0,
        amounts: [],
        lines: [{ category: null, description: "", net: 0, tax: 0, costCenters: beide }],
        issues: ["Lieferant fehlt", "Belegdatum fehlt", "Kategorie fehlt", "Beträge fehlen"],
      });
    });

    it("nur eine der beiden geht auch; leer oder ohne Angabe gibt es keine Vorgabe und keine Position", async () => {
      const t = await token(["belege:anlegen"]);
      expect((await upload(t, jpeg(11), { kost2: "NORD" })).json.lines).toMatchObject([{ costCenters: { kost1: null, kost2: "NORD" } }]);
      expect((await upload(t, jpeg(12), { kost1: "", kost2: "  " })).json.lines).toEqual([]);
      expect((await upload(t, jpeg(13))).json.lines).toEqual([]);
    });

    it("eine E-Rechnung hat sie schon in der Antwort", async () => {
      const t = await token(["belege:anlegen"]);
      const { buildEInvoice } = await import("@haben/dokumente");
      const { pdf } = await buildEInvoice(invoiceDocument("eingang"));
      const { status, json } = await upload(t, new Uint8Array(pdf), beide, "rechnung.pdf");
      expect(status).toBe(201);
      expect(json).toMatchObject({ status: "neu", extractedBy: "zugferd", lines: [{ description: "Gestaltung Flyer", net: 50_000, costCenters: beide }] });
    });

    it("die KI-Auslesung setzt sie an jede betriebliche Position, nicht an den Privatanteil", async () => {
      ki.available = true;
      await sql`update company set private_shares = '{"kfzBetrieb": 20}'::jsonb`;
      const t = await token(["belege:anlegen"]);
      const beleg = await hochgeladen(t, jpeg(14), beide);
      expect(beleg).toMatchObject({ status: "neu", extractionStatus: "fertig", category: "kfzBetrieb" });
      expect(beleg.lines).toMatchObject([
        { category: "kfzBetrieb", taxRate: 1900, net: 8_000, costCenters: beide },
        { category: "privatentnahme", taxRate: 1900, net: 2_000, costCenters: ohne },
        { category: "kfzBetrieb", taxRate: 700, net: 800, costCenters: beide },
        { category: "privatentnahme", taxRate: 700, net: 200, costCenters: ohne },
      ]);
    });

    it("ein Einfuhrumsatzsteuerbescheid trägt keine Kostenstelle, die Auslesung geht trotzdem durch", async () => {
      ki.available = true;
      ki.fields = { category: "einfuhrumsatzsteuer", amounts: [{ taxRate: 0, net: 1_900, tax: 0 }] };
      const t = await token(["belege:anlegen"]);
      const beleg = await hochgeladen(t, jpeg(15), beide);
      expect(beleg).toMatchObject({ extractionStatus: "fertig", lines: [{ category: "einfuhrumsatzsteuer", costCenters: ohne }] });
    });

    it("bleibt, wenn die Auslesung keine Beträge liest", async () => {
      ki.available = true;
      ki.fields = { amounts: [], currency: "USD" };
      const t = await token(["belege:anlegen"]);
      const beleg = await hochgeladen(t, jpeg(16), beide);
      expect(beleg).toMatchObject({ extractionStatus: "fertig", currency: "USD", amounts: [], lines: [{ category: null, net: 0, costCenters: beide }] });
    });

    it("bleibt ohne KI auch am Hinweis auf eine eigene Ausgangsrechnung", async () => {
      await sql`update company set name = ${ownSeller.name}, ust_id = ${ownSeller.ustId}, steuernummer = ${ownSeller.steuernummer}, bundesland = 'BW', iban = ${ownSeller.iban}, plz = ${ownSeller.plz}`;
      const { renderInvoicePdf } = await import("@haben/dokumente");
      const t = await token(["belege:anlegen"]);
      const beleg = await hochgeladen(t, new Uint8Array(await renderInvoicePdf(invoiceDocument("eigene"))), beide);
      expect(beleg.extractionError).toMatch(/^Das ist eine eigene Ausgangsrechnung/);
      expect(beleg.lines).toMatchObject([{ category: null, costCenters: beide }]);
    });

    it("bleibt, wenn die Kostenstelle vor der Auslesung archiviert wird", async () => {
      const t = await token(["belege:anlegen"]);
      const { json } = await upload(t, jpeg(17), { kost1: "KFZ_A" });
      await kostenstellen.setCostCenterArchived(actor, kfz, true);
      ki.available = true;
      await (await belege.reextractQueued(actor, json.id)).work;
      expect(await gespeichert(json.id)).toMatchObject([{ kost1_id: kfz }, { kost1_id: kfz }]);
    });

    it("gebucht steht sie an der Aufwandszeile im Journal", async () => {
      ki.available = true;
      const t = await token(["belege:anlegen", "belege:buchen"]);
      const { id, version } = await hochgeladen(t, jpeg(18), beide);
      expect((await send(t, "POST", `/belege/${id}/buchen`, JSON.stringify({ version }))).status).toBe(200);
      const zeilen = await sql`select distinct l.kost1, l.kost2 from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.source_type = 'document' and e.source_id = ${id} and l.kost2 is not null`;
      expect(zeilen.map((zeile) => ({ ...zeile }))).toEqual([beide]);
    });
  });

  describe("Ablehnung und Wiederholung", () => {
    it("unbekannt, archiviert oder im falschen Feld: 422 am Feld, es wird nichts angelegt", async () => {
      await kostenstellen
        .createCostCenter(actor, { dimension: "kost1", code: "ALT", name: "Altes Projekt" })
        .then((id) => kostenstellen.setCostCenterArchived(actor, id, true));
      const t = await token(["belege:anlegen"]);
      const faelle: [Record<string, string>, string[], RegExp][] = [
        [{ kost1: "KFZ_X" }, ["kost1"], /KOST1.*„KFZ_X“.*gibt es nicht/],
        // Kennungen unterscheiden Groß- und Kleinschreibung (cost_centers_dimension_code_key)
        [{ kost1: "kfz_a" }, ["kost1"], /„kfz_a“/],
        [{ kost1: "NORD" }, ["kost1"], /„NORD“/],
        [{ kost1: "KFZ_A", kost2: "KFZ_A" }, ["kost2"], /KOST2.*„KFZ_A“/],
        [{ kost1: "ALT" }, ["kost1"], /„ALT“ ist archiviert/],
        [{ kost1: "A\u0000B" }, ["kost1"], /gibt es nicht/],
        [{ kost1: "KFZ_X", kost2: "SUED" }, ["kost1", "kost2"], /„KFZ_X“.*„SUED“/],
      ];
      const { storeFile } = await import("../../storage.ts");
      expect(vi.isMockFunction(storeFile)).toBe(true);
      vi.mocked(storeFile).mockClear();
      for (const [felder, pfade, meldung] of faelle) {
        const { status, json } = await upload(t, jpeg(20), felder);
        expect(status, JSON.stringify(felder)).toBe(422);
        expect(json.error).toMatchObject({ code: "unprocessable", message: expect.stringMatching(meldung) });
        expect(json.error!.issues!.map((issue) => issue.path)).toEqual(pfade);
        // Je Feld die eigene Meldung, nicht die gemeinsame
        for (const { path, message } of json.error!.issues!) expect(message).toMatch(new RegExp(`^Die Kostenstelle ${path.toUpperCase()} „[^“]*“ [^“]*\\.$`));
      }
      expect(await anzahl("documents")).toBe(0);
      expect(storeFile).not.toHaveBeenCalled();
      expect((await upload(t, jpeg(20), { kost1: "X".repeat(37) })).status).toBe(400);
    });

    it("dieselbe Referenz oder Datei ändert nichts, auch mit anderer oder inzwischen archivierter Kostenstelle", async () => {
      const t = await token(["belege:anlegen"]);
      const referenz = { externalSource: "archiv", externalId: "4711" };
      const erster = await upload(t, jpeg(21), { ...referenz, kost1: "KFZ_A" });
      expect(erster.status).toBe(201);
      await kostenstellen.setCostCenterArchived(actor, kfz, true);
      const wiederholt = [
        await upload(t, jpeg(21), { ...referenz, kost1: "KFZ_A" }),
        await upload(t, jpeg(22), { ...referenz, kost2: "NORD" }),
        await upload(t, jpeg(21), { kost1: "GIBT_ES_NICHT" }),
      ];
      for (const { status, json } of wiederholt) {
        expect(status).toBe(200);
        expect(json).toEqual(erster.json);
      }
      expect([await anzahl("documents"), await anzahl("document_splits")]).toEqual([1, 1]);
    });

    it("gleichzeitige Anfragen mit derselben Referenz ergeben einen Beleg mit einer leeren Position", async () => {
      const t = await token(["belege:anlegen"]);
      const antworten = await Promise.all([23, 24, 25].map((n) => upload(t, jpeg(n), { externalSource: "scanner", externalId: "A-1", ...beide })));
      expect(antworten.map((antwort) => antwort.status).sort()).toEqual([200, 200, 201]);
      expect([await anzahl("documents"), await anzahl("document_splits")]).toEqual([1, 1]);
    });

    it("PATCH mit lines bleibt nach einem Upload mit Kostenstelle gesperrt", async () => {
      const t = await token(["belege:anlegen", "belege:bearbeiten"]);
      const { json } = await upload(t, jpeg(26), { kost1: "KFZ_A" });
      const lines = [{ category: "kfzBetrieb", taxRate: 1900, net: 10_000 }];
      const patch = await send(t, "PATCH", `/belege/${json.id}`, JSON.stringify({ version: json.version, lines }));
      expect(patch.status).toBe(422);
      expect(patch.json.error!.issues!.map((issue) => issue.path)).toEqual(["lines"]);
    });
  });

  /*
   * Reihenfolge der Sperren (#1978): Wer eine Kostenstelle umbenennt, hält ihre Zeile und wartet dann auf die Hash-Kette.
   * Hochladen und Auslesen sperren sie deshalb, bevor sie selbst ins Audit-Log schreiben, sonst bräche eine Seite ab.
   */
  describe("während jemand die Kostenstelle umbenennt", () => {
    async function warteAufSperre(sperrenderPid: number) {
      await vi.waitFor(
        async () => expect(await sql`select pid from pg_stat_activity where ${sperrenderPid} = any(pg_blocking_pids(pid))`).not.toHaveLength(0),
        { timeout: 5_000, interval: 20 },
      );
    }

    /** Wie renameCostCenter: erst die Zeile sperren, dann ändern; dazwischen beginnt `aktion` und wartet auf die Zeile */
    async function beimUmbenennen<T>(aktion: () => Promise<T>): Promise<T> {
      let laeuft: Promise<T> | undefined;
      await andere.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'test:andere', true)`;
        const [backend] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await tx`select id from cost_centers where id = ${kfz} for update`;
        laeuft = aktion();
        laeuft.catch(() => {});
        await warteAufSperre(backend!.pid);
        await tx`update cost_centers set name = 'Transporter B', updated_at = now() where id = ${kfz}`;
      });
      return laeuft!;
    }

    it("kommen Hochladen und erneutes Auslesen durch", async () => {
      const t = await token(["belege:anlegen"]);
      const { status, json } = await beimUmbenennen(() => upload(t, jpeg(30), beide));
      expect(status).toBe(201);
      ki.available = true;
      await (await belege.reextractQueued(actor, json.id)).work;
      await beimUmbenennen(async () => (await belege.reextractQueued(actor, json.id)).work);
      expect((await send(t, "GET", `/belege/${json.id}`)).json).toMatchObject({
        extractionStatus: "fertig",
        lines: [{ costCenters: beide }, { costCenters: beide }],
      });
    }, 30_000);
  });
});
