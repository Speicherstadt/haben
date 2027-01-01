import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** Kopftext in Entwürfen ohne Auftragsbestätigung und in der Auskunft für KI-Assistenten, gespeicherter Schalter für die Empfangsbestätigung */
describe.skipIf(!testDatabaseUrl)("Lieferschein: Kopftext ohne Auftragsbestätigung und Schalter (Postgres)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let mcp: typeof import("../mcp/lieferscheine.ts");
  let invoiceId: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    mcp = await import("../mcp/lieferscheine.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate letterhead_profiles, text_blocks, delivery_notes, delivery_note_drafts, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company, delivery_note_number_counters cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    const contact = await stammdaten.createContact(actor, {
      ...{ kundennummer: "10001", name: "Nordwerk Software GmbH", strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE" },
      ...{ email: "", ustId: "", iban: "", leitwegId: "", defaultFormat: null },
    });
    const draft = await invoices.createDraft(actor, {
      ...{ contactId: contact.id, issueDate: "2026-10-02", serviceFrom: null, serviceTo: null, paymentTermDays: 14, format: "zugferd", note: "" },
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std.", unitPrice: 10_000, taxRate: 1900 }],
    });
    invoiceId = (await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand)).id;
    await stammdaten.createTextBlock(actor, { name: "LS", kind: "kopf", text: "Wir liefern Ihnen:", contactId: null, standardFuer: "lieferschein" });
  }, 30_000);

  it("freier Entwurf beginnt mit dem Standard-Kopftext", async () => {
    const { id } = await invoices.createFreeDeliveryNoteDraft(actor, "2026-10-05");
    expect(await invoices.getDeliveryNote(id)).toMatchObject({ intro: "Wir liefern Ihnen:" });
  });

  it("Entwurf zur Rechnung beginnt mit dem Standard-Kopftext", async () => {
    const { id } = await invoices.createInvoiceDeliveryNoteDraft(actor, invoiceId, "2026-10-05");
    expect(await invoices.getDeliveryNote(id)).toMatchObject({ intro: "Wir liefern Ihnen:" });
  });

  it("Entwurf zur Rechnung nimmt den genannten Kopftext statt des Standards", async () => {
    const { id } = await invoices.createInvoiceDeliveryNoteDraft(actor, invoiceId, "2026-10-05", { intro: "Ihr Abruf 4711" });
    expect(await invoices.getDeliveryNote(id)).toMatchObject({ intro: "Ihr Abruf 4711" });
  });

  it("KI-Assistent nennt den Kopftext als einleitung", async () => {
    const { id } = await invoices.createInvoiceDeliveryNoteDraft(actor, invoiceId, "2026-10-05", { intro: "Ihr Abruf 4711" });
    expect(await mcp.lieferschein({ id }, (path) => path)).toMatchObject({ einleitung: "Ihr Abruf 4711" });
  });

  it("speichert den Schalter Empfangsbestätigung und gibt ihn an das PDF weiter", async () => {
    await stammdaten.saveDesign(actor, { receiptConfirmation: false });
    expect((await stammdaten.loadLetterhead()).options).toMatchObject({ receiptConfirmation: false });
  });
});
