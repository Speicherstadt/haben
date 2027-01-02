import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pdfFehlerMiddleware } from "../../pdf-fehler.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

vi.mock("../../auth.ts", () => ({
  auth: () => ({
    api: {
      getSession: async () => ({
        session: { createdAt: new Date() },
        user: { id: "konto", name: "Konto", email: "konto@example.com", role: "inhaber" },
      }),
    },
  }),
}));

describe.skipIf(!testDatabaseUrl)("Entwurfs-PDF, wenn der Render-Prozess abbricht (Postgres)", () => {
  let invoices: typeof import("./index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const NICHT_SETZBAR = "\u05e9 \u302a".repeat(13);

  beforeAll(async () => {
    sql = await setupTestDb({ echtePdf: true });
    invoices = await import("./index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', 14)`;
  });

  it("der Abruf antwortet mit der Meldung statt mit einem internen Fehler", async () => {
    const adresse = { strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE", email: "kunde@example.com" };
    const contact = await contacts.createContact(actor, {
      ...adresse,
      kundennummer: "10001",
      name: NICHT_SETZBAR,
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const line = { description: "Wartung", quantity: 1000, unit: "Stk." as const, unitPrice: 5000, taxRate: 1900 as const };
    const kopf = { issueDate: "2026-11-02", serviceFrom: null, serviceTo: null, note: "", paymentTermDays: 14, format: "zugferd" as const };
    const { id } = await invoices.createDraft(actor, { ...kopf, contactId: contact.id, lines: [line] });

    const { Route } = await import("../../../routes/api/entwurf/rechnung.$id.ts");
    const { GET } = (Route.options.server as unknown as { handlers: { GET: (a: unknown) => Promise<Response> } }).handlers;
    const abruf = () => GET({ request: new Request(`http://localhost/api/entwurf/rechnung/${id}`), params: { id } });
    const antwort = await (pdfFehlerMiddleware.options.server!({ next: abruf } as never) as unknown as Promise<Response>);
    expect(antwort.status).toBe(422);
    expect(antwort.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await antwort.text()).toMatch(/konnte nicht erzeugt werden: .*ungewöhnlichen Zeichen/);
  }, 60_000);
});
