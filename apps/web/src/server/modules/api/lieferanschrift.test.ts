import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Abweichende Lieferanschrift (#913) an Rechnungs- und Angebotsentwürfen über die REST-API */

describe.skipIf(!testDatabaseUrl)("REST-API: Lieferanschrift an Entwürfen (Postgres, #913)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  let token: string;

  const lager = { name: "Händler Nord GmbH, Lager Süd", adresszusatz: "", strasse: "Lagerweg 7", plz: "80331", ort: "München", land: "DE" };
  const line = { description: "Messgerät", quantity: 1000, unit: "Stk.", unitPrice: 50_000, taxRate: 1900 };

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    mcpServer = await import("../mcp/server.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, quote_lines, quotes, invoice_lines, invoices, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14)`;
    await mcp.setMcpEnabled(actor, true);
    const contact = await stammdaten.createContact(actor, {
      kundennummer: "10001",
      name: "Händler Nord GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "einkauf@haendler.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: "zugferd",
    });
    contactId = contact.id;
    const scopes: Scope[] = ["rechnungen:entwuerfe", "angebote:entwuerfe"];
    token = (await mcp.createMcpToken({ name: "Auslieferung", days: 30, scopes }, new Date(), actor)).token;
  });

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

  it.each(["/rechnungen", "/angebote"])("setzt, liest, behält und entfernt die Lieferanschrift (%s)", async (collection) => {
    const created = await call("POST", collection, { contactId, lines: [line], deliveryAddress: lager });
    expect(created.status).toBe(201);
    expect(created.body.deliveryAddress).toEqual(lager);
    const id = created.body.id;
    expect((await call("PATCH", `${collection}/${id}`, { note: "Danke" })).body.deliveryAddress).toEqual(lager);
    expect((await call("GET", `${collection}/${id}`)).body.deliveryAddress).toEqual(lager);
    expect((await call("PATCH", `${collection}/${id}`, { deliveryAddress: null })).body.deliveryAddress).toBeNull();
  });

  it("lehnt eine unvollständige Lieferanschrift ab und nennt das Feld", async () => {
    const response = await call("POST", "/rechnungen", { contactId, lines: [line], deliveryAddress: { ...lager, plz: "8033" } });
    expect(response.status).toBe(400);
    expect(response.body.error.issues).toContainEqual(expect.objectContaining({ path: "deliveryAddress.plz" }));
  });

  it("liefert ohne Lieferanschrift null", async () => {
    expect((await call("POST", "/rechnungen", { contactId, lines: [line] })).body.deliveryAddress).toBeNull();
  });
});
