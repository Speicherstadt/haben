import { setTimeout as pause } from "node:timers/promises";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Externe Referenz und Storno (#1315), Fälle aus dem TDD-Review: ein Storno, das zwischen der Suche nach der Referenz und der
 * Antwort festgeschrieben wird, und eine Bestätigung, die nach dem Storno ohne die Referenz neu berechnet ist.
 */
describe.skipIf(!testDatabaseUrl)("Externe Referenz und Storno an den drei Endpunkten (Postgres, #1315)", () => {
  let api: typeof import("./index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const reference = { externalSource: "etsy", externalId: "3141592653" };
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const lines = [{ description: "Messgerät", quantity: 3_000, unit: "Stk." as const, unitPrice: 50_000, taxRate: 1900 as const }];
  let token: string;
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    api = await import("./index.ts");
    rechnungen = await import("../rechnungen/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    const mcp = await import("../mcp/index.ts");
    (await import("../mcp/server.ts")).resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, order_confirmations, order_confirmation_number_counters, quote_choices, quote_lines, quotes,
      quote_number_counters, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    await mcp.setMcpEnabled(actor, true);
    const kunde = { kundennummer: "10001", name: "Händler GmbH", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE" };
    const { createContact } = await import("../stammdaten/index.ts");
    contactId = (await createContact(actor, { ...kunde, email: "", ustId: "", iban: "", leitwegId: "", defaultFormat: null })).id;
    token = (await mcp.createMcpToken({ name: "Shop", days: 30, scopes: ["rechnungen:entwuerfe"] }, new Date(), actor)).token;
  });

  async function post(path: string, body: object) {
    const response = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, ...reference }),
      }),
    );
    return { status: response.status, json: (await response.json()) as { id: string; listStatus: string; error?: { message: string } } };
  }

  async function confirmation() {
    const input = rechnungen.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines });
    return (await rechnungen.createOrderConfirmation(actor, input, "2026-10-02", { id: crypto.randomUUID() })).confirmation.id;
  }
  async function quote() {
    const draft = { contactId, issueDate: "2026-10-01", validUntil: "2099-12-31", serviceFrom: null, serviceTo: null, note: "", lines };
    return (await rechnungen.finalizeQuote(actor, (await rechnungen.createQuoteDraft(actor, draft)).id)).id;
  }

  /** Wartet, bis eine andere Verbindung an einer Sperre hängt */
  async function untilBlocked() {
    for (const deadline = Date.now() + 10_000; Date.now() < deadline; await pause(20)) {
      const [row] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      if (row!.n > 0) return;
    }
    throw new Error("Keine Anfrage wartet auf die Sperre");
  }

  it.each(["/rechnungen", "/angebote", "/auftragsbestaetigungen"])(
    "%s: wird die Rechnung nach der Suche und vor der Antwort storniert, kommt nicht die stornierte mit 200",
    async (kind) => {
      const path = kind === "/rechnungen" ? kind : `${kind}/${kind === "/angebote" ? await quote() : await confirmation()}/rechnung`;
      const body = kind === "/rechnungen" ? { issueDate: today, lines } : {};
      const first = (await post(path, body)).json.id;
      if (kind === "/rechnungen") await sql`update invoices set contact_id = ${contactId} where id = ${first}`;
      await rechnungen.finalizeInvoice(actor, first, kleinunternehmerStand);

      let answer: ReturnType<typeof post> | undefined;
      await sql.begin(async (tx) => {
        // Die Suche nach der Referenz liest nur invoices, die Antwort auch contacts: Dort wartet die Anfrage auf das Storno
        await tx`lock table contacts in access exclusive mode`;
        answer = post(path, body);
        await untilBlocked();
        const [storno] = await tx`insert into invoices (kind, corrects_id, reduction_rule, contact_id, issue_date, due_date, net, tax, gross, pdf)
          select 'storno', id, 'rueckgewaehr', contact_id, ${today}, ${today}, -net, -tax, -gross, ${Buffer.from("%PDF Test")} from invoices where id = ${first}
          returning id`;
        await tx`insert into invoice_lines (invoice_id, position, description, quantity, unit, unit_price, tax_rate, net)
          select ${storno!.id}, position, description, quantity, unit, -unit_price, tax_rate, -net from invoice_lines where invoice_id = ${first}`;
        await tx`insert into invoice_taxes (invoice_id, rate, base, tax) select ${storno!.id}, rate, -base, -tax from invoice_taxes where invoice_id = ${first}`;
        await tx`update invoices set status = 'final', number = 'ST-1', locked_at = now() where id = ${storno!.id}`;
        // Wie cancelInvoice: Das Storno gibt das Angebot in derselben Transaktion frei
        await tx`update quotes set invoice_id = null where invoice_id = ${first}`;
      });
      const { status, json } = await answer!;
      expect([status, json.listStatus], JSON.stringify(json.error)).toEqual([201, "entwurf"]);
      expect(json.id).not.toBe(first);
    },
    30_000,
  );

  it("ist die Bestätigung nach dem Storno ohne die Referenz neu berechnet, kommt 409 statt der stornierten Rechnung", async () => {
    const id = await confirmation();
    const first = (await post(`/auftragsbestaetigungen/${id}/rechnung`, {})).json.id;
    await rechnungen.finalizeInvoice(actor, first, kleinunternehmerStand);
    await rechnungen.cancelInvoice(actor, first, today);
    await rechnungen.confirmationToInvoice(actor, id, today);
    const response = await post(`/auftragsbestaetigungen/${id}/rechnung`, {});
    expect(response.status).toBe(409);
    expect(response.json.error!.message).toContain("schon berechnet");
  }, 30_000);
});

describe("Aufruf von vorn, wenn die Rechnung zur Referenz inzwischen storniert ist (#1315)", () => {
  const request = {} as import("./http.ts").ApiRequest;

  it("gibt nach drei Versuchen auf und sagt es, statt endlos zu wiederholen", async () => {
    const { repeatWhenCancelled } = await import("./reference-answer.ts");
    const attempt = vi.fn(async () => null);
    expect(await repeatWhenCancelled(attempt)(request)).toMatchObject({
      status: 422,
      body: { error: { code: "unprocessable", message: expect.stringMatching(/storniert.*Nichts angelegt.*noch einmal/) } },
    });
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it("nimmt die erste Antwort und wiederholt danach nicht mehr", async () => {
    const { repeatWhenCancelled } = await import("./reference-answer.ts");
    const attempt = vi.fn(async () => (attempt.mock.calls.length < 2 ? null : { status: 201 }));
    expect(await repeatWhenCancelled(attempt)(request)).toEqual({ status: 201 });
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
