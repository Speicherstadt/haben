import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { userMessage } from "../../errors.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

// Lässt sich das PDF nicht setzen, bleibt der Entwurf unverändert, und die übrigen Rechnungen gehen weiter
describe.skipIf(!testDatabaseUrl)("Festschreiben, wenn der Render-Prozess abbricht (Postgres)", () => {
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

  async function entwurf(kundennummer: string, name: string): Promise<string> {
    const adresse = { strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE", email: "kunde@example.com" };
    const contact = await contacts.createContact(actor, { ...adresse, kundennummer, name, ustId: "", iban: "", leitwegId: "", defaultFormat: null });
    const line = { description: "Wartung", quantity: 1000, unit: "Stk." as const, unitPrice: 5000, taxRate: 1900 as const };
    const kopf = { issueDate: "2026-11-02", serviceFrom: null, serviceTo: null, note: "", paymentTermDays: 14, format: "zugferd" as const };
    return (await invoices.createDraft(actor, { ...kopf, contactId: contact.id, lines: [line] })).id;
  }

  const festschreiben = (id: string) => invoices.finalizeInvoice(actor, id, kleinunternehmerStand);

  it("der Entwurf bleibt mit einer verständlichen Meldung stehen, eine gleichzeitige Rechnung bekommt die erste Nummer", async () => {
    const [kaputt, gut] = [await entwurf("10001", NICHT_SETZBAR), await entwurf("10002", "Hausverwaltung Beispiel GmbH")];
    const [erste, zweite] = await Promise.allSettled([festschreiben(kaputt), festschreiben(gut)]);

    expect(erste.status).toBe("rejected");
    expect(userMessage((erste as PromiseRejectedResult).reason)).toMatch(/^Rechnungs-PDF konnte nicht erzeugt werden: .*ungewöhnlichen Zeichen/);
    expect(zweite).toMatchObject({ status: "fulfilled", value: { status: "final" } });

    const zeilen = await sql<{ id: string; status: string; number: string | null }[]>`select id, status, number from invoices`;
    expect(zeilen.find(({ id }) => id === kaputt)).toMatchObject({ status: "draft", number: null });
    expect(zeilen.find(({ id }) => id === gut)?.number).toMatch(/0*1$/);
    expect(await sql`select 1 from journal_entries where source_id = ${kaputt}`).toHaveLength(0);
  }, 60_000);
});
