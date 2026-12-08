import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("REST-API: Anhänge in die E-Rechnung (Postgres, #1279)", () => {
  let api: typeof import("./index.ts");
  let mcp: typeof import("../mcp/index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;
  let token: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber') on conflict do nothing`;
    api = await import("./index.ts");
    mcp = await import("../mcp/index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate mcp_calls, mcp_tokens, mail_log, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', true)`;
    await mcp.setMcpEnabled(actor, true);
    contactId = (
      await contacts.createContact(actor, {
        name: "Erika Käuferin",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      } as never)
    ).id;
    token = (await mcp.createMcpToken({ name: "Shop", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
  }, 30_000);

  const call = (method: string, path: string, body?: unknown) =>
    api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const lines = [{ description: "Beratung", quantity: 1, unit: "Std.", unitPrice: 100, taxRate: 0 }];

  it("POST /rechnungen nimmt attachmentsInEInvoice an und nennt es in der Antwort, Vorgabe false", async () => {
    const ohne = await (await call("POST", "/rechnungen", { contactId, lines })).json();
    expect(ohne.attachmentsInEInvoice).toBe(false);
    const response = await call("POST", "/rechnungen", { contactId, lines, attachmentsInEInvoice: true });
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(201);
    expect(body.attachmentsInEInvoice).toBe(true);
    const [row] = await sql`select attachments_in_einvoice from invoices where id = ${body.id}`;
    expect(row).toEqual({ attachments_in_einvoice: true });
  });

  it("ein PATCH ohne das Feld behält die Auswahl aus der Oberfläche, false schaltet sie aus", async () => {
    const draft = await rechnungen.createDraft(actor, {
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      attachmentsInEInvoice: true,
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std.", unitPrice: 10_000, taxRate: 0 }],
    } as never);
    const response = await call("PATCH", `/rechnungen/${draft.id}`, { note: "Anderer Fußtext" });
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
    const [row] = await sql`select note, attachments_in_einvoice from invoices where id = ${draft.id}`;
    expect(row).toEqual({ note: "Anderer Fußtext", attachments_in_einvoice: true });
    expect((await (await call("PATCH", `/rechnungen/${draft.id}`, { attachmentsInEInvoice: false })).json()).attachmentsInEInvoice).toBe(false);
  });
});
