import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * GET /api/v1/rechnungen/extern (#4253): der Stand aller eingelieferten Ausgangsrechnungen als Liste. Die meisten Einträge
 * stehen ohne Datei in der Datenbank; so zeigt jeder Test zugleich, dass die Liste keine PDFs liest. Erfundene Daten.
 */

describe.skipIf(!testDatabaseUrl)("REST-API GET /api/v1/rechnungen/extern (Postgres, #4253)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  type Eintrag = Record<string, unknown> & { id: string };
  type Liste = { data: Eintrag[]; total: number; limit: number; offset: number; error?: { code: string; message: string } };
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let belege: typeof import("../belege/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    belege = await import("../belege/index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, inbox_outgoing, allocations, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'soll', 'SKR03', 14, '[]'::jsonb)`;
    await mcp.setMcpEnabled(actor, true);
  });

  async function token(scopes: Scope[] = ["rechnungen:extern"]) {
    return (await mcp.createMcpToken({ name: "Backoffice", days: 30, scopes }, new Date(), actor)).token;
  }

  async function get(tokenValue: string, path: string) {
    const response = await api.handleApiRequest(new Request(`http://localhost:3000/api/v1${path}`, { headers: { Authorization: `Bearer ${tokenValue}` } }));
    return { status: response.status, json: (await response.json()) as Liste };
  }

  /** Ein wartender Eintrag ohne Datei im Speicher */
  async function eintrag(name: string, herkunft = "api", createdAt = "2026-12-01T08:00:00Z", status = "offen") {
    const [row] = await sql`insert into inbox_outgoing (sha256, filename, mime_type, size, sender, subject, herkunft, status, created_at)
      values (${`sha-${name}`}, ${`${name}.pdf`}, 'application/pdf', 1, 'Backoffice', '', ${herkunft}, ${status}, ${createdAt}) returning id`;
    return row!.id as string;
  }

  it("listet die neuesten zuerst mit genau den Feldern aus dem Stand, ohne eine Datei zu lesen", async () => {
    const alt = await eintrag("alt", "email", "2026-11-30T08:00:00Z");
    const neu = await eintrag("neu", "api", "2026-12-21T09:12:00Z");

    const antwort = await get(await token(), "/rechnungen/extern");

    expect(antwort.status).toBe(200);
    expect(antwort.json).toEqual({
      data: [
        {
          id: neu,
          status: "offen",
          filename: "neu.pdf",
          herkunft: "api",
          invoiceId: null,
          createdAt: "2026-12-21T09:12:00.000Z",
          url: "http://localhost:3000/rechnungen",
        },
        expect.objectContaining({ id: alt, herkunft: "email" }),
      ],
      total: 2,
      limit: 100,
      offset: 0,
    });
  });

  it("sortiert nach dem Zeitpunkt, auch wenn die IDs anders herum liegen", async () => {
    const zeilen = [
      ["00000000-0000-4000-8000-000000000001", "2026-12-03T08:00:00Z"],
      ["00000000-0000-4000-8000-000000000002", "2026-12-01T08:00:00Z"],
      ["00000000-0000-4000-8000-000000000003", "2026-12-02T08:00:00Z"],
    ] as const;
    for (const [id, createdAt] of zeilen) await sql`update inbox_outgoing set id = ${id} where id = ${await eintrag(id, "api", createdAt)}`;

    const { json } = await get(await token(), "/rechnungen/extern");

    expect(json.data.map((e) => e.id)).toEqual([zeilen[0][0], zeilen[2][0], zeilen[1][0]]);
  });

  it("grenzt nach status und herkunft ein, total zählt die Treffer", async () => {
    const offenApi = await eintrag("a", "api");
    const offenMail = await eintrag("b", "email");
    const verworfen = await eintrag("c", "upload", "2026-12-01T08:00:00Z", "verworfen");
    const t = await token();
    const ids = async (query: string) => {
      const { json } = await get(t, `/rechnungen/extern?${query}`);
      expect(json.total, query).toBe(json.data.length);
      return json.data.map((e) => e.id).sort();
    };

    expect(await ids("status=offen")).toEqual([offenApi, offenMail].sort());
    expect(await ids("status=verworfen")).toEqual([verworfen]);
    expect(await ids("status=uebernommen")).toEqual([]);
    expect(await ids("herkunft=upload")).toEqual([verworfen]);
    expect(await ids("herkunft=email&status=offen")).toEqual([offenMail]);
    expect(await ids("herkunft=email&status=verworfen")).toEqual([]);
    expect((await get(t, "/rechnungen/extern?status=offen&limit=1")).json).toMatchObject({ total: 2, limit: 1 });
  });

  it("antwortet auf unbekannte Werte und Parameter mit 400", async () => {
    const t = await token();
    for (const query of ["status=bezahlt", "herkunft=ftp", "status=", "seit=2026-01-01", "limit=0", "limit=501", "offset=-1"]) {
      const antwort = await get(t, `/rechnungen/extern?${query}`);
      expect(antwort.status, query).toBe(400);
      expect(antwort.json.error!.code, query).toBe("validation_failed");
    }
  });

  it("liefert beim Blättern jeden Eintrag genau einmal, auch bei gleichem Zeitpunkt", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await eintrag(`gleich-${i}`));
    const t = await token();

    const gelesen: string[] = [];
    for (let offset = 0; offset < ids.length; offset += 2) {
      const { json } = await get(t, `/rechnungen/extern?limit=2&offset=${offset}`);
      expect(json.total).toBe(7);
      gelesen.push(...json.data.map((e) => e.id));
    }

    // Bei gleichem Zeitpunkt nach ID, absteigend wie die Zeit
    expect(gelesen).toEqual([...ids].sort().reverse());
  });

  it("zeigt nach dem Übernehmen und Verwerfen den neuen Stand mit denselben Feldern wie die Einzelabfrage", async () => {
    const t = await token();
    const pdf = (marker: string) => new TextEncoder().encode(`%PDF-1.4\n% ${marker}\n%%EOF\n`);
    const einliefern = async (marker: string) =>
      (await belege.einliefernAusgang(actor, { bytes: pdf(marker), filename: `${marker}.pdf` }, { tokenName: "Backoffice", angaben: null })).row.id;
    const uebernommen = await einliefern("uebernommen");
    const verworfen = await einliefern("verworfen");
    const offen = await einliefern("offen");
    const { id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Muster Technik GmbH",
      strasse: "Marktplatz 3",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const { id: invoiceId } = await rechnungen.adoptForeignInvoice(
      actor,
      { number: "BO-1042", issueDate: "2026-09-25", dueDate: "2026-10-09", contactId, taxes: [{ rate: 1900, net: 1000, tax: 190 }] },
      pdf("uebernommen"),
      kleinunternehmerStand,
      null,
      (tx, id) => belege.markOutgoingAdopted(actor, uebernommen, id, tx),
    );
    await belege.discardOutgoing(actor, verworfen);

    const { json } = await get(t, "/rechnungen/extern");
    const stand = new Map(json.data.map((e) => [e.id, e]));
    expect(stand.get(uebernommen)).toMatchObject({ status: "uebernommen", invoiceId, url: `http://localhost:3000/rechnungen/${invoiceId}` });
    expect(stand.get(verworfen)).toMatchObject({ status: "verworfen", invoiceId: null });
    expect(stand.get(offen)).toMatchObject({ status: "offen", invoiceId: null });
    expect((await get(t, "/rechnungen/extern?status=uebernommen")).json.data.map((e) => e.id)).toEqual([uebernommen]);
    for (const [id, zeile] of stand) expect((await get(t, `/rechnungen/extern/${id}`)).json, id).toMatchObject(zeile);
  }, 30_000);

  it("verlangt das Recht rechnungen:extern", async () => {
    for (const scopes of [["rechnungen:lesen"], ["rechnungen:entwuerfe"], ["uebersicht:lesen"]] as Scope[][]) {
      const antwort = await get(await token(scopes), "/rechnungen/extern");
      expect(antwort.status, scopes[0]).toBe(403);
      expect(antwort.json.error!.message).toContain("rechnungen:extern");
    }
    expect((await get("hb_falsch", "/rechnungen/extern")).status).toBe(401);
  });

  it("steht mit Recht, Filtern und Antwortschema in der OpenAPI-Beschreibung", () => {
    const doc = api.openApiDocument() as unknown as {
      paths: Record<
        string,
        {
          get: {
            security: { token: string[] }[];
            parameters: { name: string }[];
            responses: Record<string, { content: Record<string, { schema: { $ref: string } }> }>;
          };
        }
      >;
    };
    const { get } = doc.paths["/rechnungen/extern"]!;
    expect(get.security).toEqual([{ token: ["rechnungen:extern"] }]);
    expect(get.parameters.map((p) => p.name).sort()).toEqual(["herkunft", "limit", "offset", "status"]);
    expect(get.responses["200"]!.content["application/json"]!.schema.$ref).toBe("#/components/schemas/ExternalInvoiceList");
  });
});
