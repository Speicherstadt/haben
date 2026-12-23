import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Zahlungsziel am Kontakt (#2585) über die REST-API: lesen, ändern, und neue Rechnungen und Vorlagen beginnen damit. In den Firmendaten stehen 14 Tage. */

describe.skipIf(!testDatabaseUrl)("REST-API: Zahlungsziel des Kunden (Postgres, #2585)", () => {
  type Scope = import("../mcp/index.ts").TokenScope;
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let mcpServer: typeof import("../mcp/server.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let token: string;
  let contactId: string;

  const line = { description: "Trockenbau", quantity: 1000, unit: "Std.", unitPrice: 6_000, taxRate: 1900 };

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
    await leeren(
      sql,
    )`truncate mcp_calls, mcp_tokens, recurring_invoices, quote_lines, quotes, invoice_lines, invoices, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '72072', 'Tübingen', 'rechnung@example.com', '86/123/45678', 'BW',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14)`;
    await mcp.setMcpEnabled(actor, true);
    const scopes: Scope[] = ["kontakte:lesen", "kontakte:schreiben", "rechnungen:entwuerfe", "rechnungen:vorlagen-anlegen"];
    token = (await mcp.createMcpToken({ name: "Zahlungsziel", days: 30, scopes }, new Date(), actor)).token;
    const contact = await call("POST", "/kontakte", {
      name: "Bauträger Beispiel GmbH",
      paymentTermDays: 30,
      skonto: [{ days: 20, percent: 200 }],
    });
    expect(contact.status).toBe(201);
    contactId = contact.body.id;
  });

  async function call(method: string, path: string, body?: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }

  it("liest und ändert das Ziel am Kontakt; ein PATCH ohne das Feld lässt es stehen", async () => {
    expect((await call("GET", `/kontakte/${contactId}`)).body).toMatchObject({ paymentTermDays: 30 });
    expect((await call("PATCH", `/kontakte/${contactId}`, { ort: "Reutlingen" })).body).toMatchObject({ paymentTermDays: 30 });
    expect((await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: 60 })).body).toMatchObject({ paymentTermDays: 60 });
    expect((await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: null })).body).toMatchObject({ paymentTermDays: null });
  });

  it("lehnt ein Ziel ab, das kürzer ist als das Skonto des Kunden, und nennt die Stufe", async () => {
    const abgelehnt = await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: 10 });
    expect(abgelehnt.status).toBe(422);
    expect(JSON.stringify(abgelehnt.body)).toContain("Die Skontofrist von 20 Tagen ist länger als das Zahlungsziel von 10 Tagen.");
    expect((await call("GET", `/kontakte/${contactId}`)).body).toMatchObject({ paymentTermDays: 30 });
    expect((await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: 14.5 })).status).toBe(400);
  });

  it("eine neue Rechnung nimmt das Ziel des Kunden und misst sein Skonto daran; ein gesendeter Wert geht vor", async () => {
    const created = await call("POST", "/rechnungen", { contactId, issueDate: "2026-10-05", lines: [line] });
    expect(created.status).toBe(201);
    // 30 Tage nach dem 05.10.2026: Mittwoch, 04.11.
    expect(created.body).toMatchObject({ paymentTermDays: 30, dueDate: "2026-11-04", skonto: [{ days: 20, percent: 200 }] });

    const eigene = await call("POST", "/rechnungen", { contactId, issueDate: "2026-10-05", paymentTermDays: 14, lines: [line] });
    expect(eigene.body).toMatchObject({ paymentTermDays: 14, dueDate: "2026-10-19", skonto: [] });
  });

  it("ohne Ziel am Kontakt und ohne Kontakt gelten die Firmendaten", async () => {
    await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: null });
    expect((await call("POST", "/rechnungen", { contactId, lines: [line] })).body).toMatchObject({ paymentTermDays: 14, skonto: [] });
    expect((await call("POST", "/rechnungen", { lines: [line] })).body).toMatchObject({ paymentTermDays: 14 });
  });

  it("eine neue Vorlage nimmt das Ziel des Kunden, ein gesendeter Wert geht vor; gespeicherte Vorlagen behalten ihres", async () => {
    const vorlage = { name: "Wartung", contactId, nextDate: "2027-01-31", recurrence: "P1M", lines: [{ ...line, unit: "Psch." }] };
    const tage = async (id: string) => (await sql`select payment_term_days from recurring_invoices where id = ${id}`)[0]!.payment_term_days;
    const created = await call("POST", "/rechnungen/wiederkehrend", vorlage);
    expect(created.status).toBe(201);
    expect(await tage(created.body.id)).toBe(30);
    expect(await tage((await call("POST", "/rechnungen/wiederkehrend", { ...vorlage, paymentTermDays: 7 })).body.id)).toBe(7);

    await call("PATCH", `/kontakte/${contactId}`, { paymentTermDays: 60 });
    expect(await tage(created.body.id)).toBe(30);
  });
});
