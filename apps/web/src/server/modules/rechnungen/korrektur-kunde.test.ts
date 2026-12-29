import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { DraftInput } from "./draft-schema.ts";

const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("Kunde einer Korrektur (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let sql: postgres.Sql;
  let kunde: string;
  let anderer: string;
  let korrektur: string;

  const entwurf = (contactId: string | null, unitPrice: number): DraftInput => ({
    contactId,
    issueDate: "2026-09-01",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 0,
    format: "zugferd",
    note: "",
    lines: [{ description: "Beratung", detail: "", itemNumber: "", quantity: 1000, unit: "Psch.", unitPrice, taxRate: 1900 }],
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
  }, 120_000);
  afterAll(async () => void (await sql?.end()));

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate journal_lines, journal_entries, invoice_taxes, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'r@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR03', 14)`;
    const kontakte = await import("../stammdaten/contacts.ts");
    const kontakt = async (kundennummer: string, name: string) =>
      (
        await kontakte.createContact(actor, {
          kundennummer,
          name,
          strasse: "Weg 1",
          plz: "20457",
          ort: "Hamburg",
          land: "DE",
          email: `k${kundennummer}@example.com`,
          ustId: "",
          iban: "",
          leitwegId: "",
          defaultFormat: null,
        })
      ).id;
    kunde = await kontakt("1", "Kunde A");
    anderer = await kontakt("2", "Kunde B");
    const rechnung = await rechnungen.createDraft(actor, entwurf(kunde, 100_00));
    await rechnungen.finalizeInvoice(actor, rechnung.id, kleinunternehmerStand);
    korrektur = (await rechnungen.createCorrection(actor, rechnung.id, "2026-09-02")).id;
  }, 60_000);

  it.each([
    ["einen anderen Kunden", (): string => anderer],
    ["keinen Kunden", (): null => null],
  ] as const)("speichert für den Entwurf %s nicht", async (_, wahl) => {
    await expect(rechnungen.updateDraft(actor, korrektur, entwurf(wahl(), -20_00))).rejects.toThrow(
      /Kunden der ursprünglichen Rechnung\. .*storniere sie und stelle dem richtigen eine neue aus/,
    );
    const [zeile] = await sql`select contact_id from invoices where id = ${korrektur}`;
    expect(zeile!.contact_id).toBe(kunde);
  });

  it("schreibt einen schon umgehängten Entwurf erst mit dem richtigen Kunden fest", async () => {
    await rechnungen.updateDraft(actor, korrektur, entwurf(kunde, -20_00));
    await sql`update invoices set contact_id = ${anderer} where id = ${korrektur}`;
    expect(await rechnungen.finalizeIssues(korrektur)).toContainEqual(expect.stringContaining("anderen Kunden als die ursprüngliche Rechnung"));
    await expect(rechnungen.finalizeInvoice(actor, korrektur, kleinunternehmerStand)).rejects.toThrow("anderen Kunden als die ursprüngliche Rechnung");

    // Zurück geht es auch, wenn der Kontakt inzwischen kein Kunde mehr ist
    await sql`update contacts set is_customer = false, is_supplier = true where id = ${kunde}`;
    await rechnungen.updateDraft(actor, korrektur, entwurf(kunde, -20_00));
    expect(await rechnungen.finalizeInvoice(actor, korrektur, kleinunternehmerStand)).toMatchObject({ status: "final", contactId: kunde });
  });
});
