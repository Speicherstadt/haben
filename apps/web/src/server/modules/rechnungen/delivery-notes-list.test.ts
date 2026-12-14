import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Liste aller Lieferscheine unter Verkauf (#2927) */
describe.skipIf(!testDatabaseUrl)("Liste der Lieferscheine (Postgres)", () => {
  let list: typeof import("./delivery-notes-list.ts");
  let notes: typeof import("./delivery-notes.ts");
  let changes: typeof import("./delivery-note-changes.ts");
  let confirmations: typeof import("./order-confirmations.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const lines = [{ description: "Messgerät MX-200", quantity: 4_000, unit: "Stk." as const, unitPrice: 12_000, taxRate: 1900 as const }];

  beforeAll(async () => {
    sql = await setupTestDb();
    list = await import("./delivery-notes-list.ts");
    notes = await import("./delivery-notes.ts");
    changes = await import("./delivery-note-changes.ts");
    confirmations = await import("./order-confirmations.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, order_confirmations, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
  });

  async function createConfirmation(name: string) {
    const { id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name,
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const parsed = confirmations.directConfirmationSchema.parse({ contactId, issueDate: "2026-10-02", lines });
    return (await confirmations.createOrderConfirmation(actor, parsed, "2026-10-02", { id: crypto.randomUUID() })).confirmation;
  }

  async function createFinalNote(confirmationId: string, day: string) {
    const { id } = await notes.createDeliveryNoteDraft(actor, confirmationId, day);
    await notes.finalizeDeliveryNote(actor, id);
    return id;
  }

  const rows = (page: Awaited<ReturnType<typeof list.listAllDeliveryNotes>>) =>
    page.data.map((n) => [n.number ?? n.replacesNumber, n.status, n.customer, n.confirmationNumber, n.cancelled, n.replacedBy]);

  it("Entwürfe zuerst, dann nach Nummer absteigend; mit Kunde, Auftragsbestätigung, Storno und Ersatz", async () => {
    expect(await list.listAllDeliveryNotes({ limit: 50, offset: 0 })).toEqual({ data: [], total: 0, limit: 50, offset: 0 });
    expect(await list.deliveryNoteCount()).toBe(0);
    const nordwerk = await createConfirmation("Nordwerk Software GmbH");
    const rheinpixel = await createConfirmation("Rheinpixel GmbH");
    const first = await createFinalNote(nordwerk.id, "2026-10-05");
    const second = await createFinalNote(rheinpixel.id, "2026-10-06");
    await changes.cancelDeliveryNote(actor, first, "2026-10-07");
    const correction = await changes.correctDeliveryNote(actor, second, "2026-10-08");
    await notes.finalizeDeliveryNote(actor, correction.id);
    // Neuer Entwurf und eine offene Korrektur des neuen Lieferscheins
    await notes.createDeliveryNoteDraft(actor, nordwerk.id, "2026-10-09");
    await changes.correctDeliveryNote(actor, correction.id, "2026-10-10");

    const page = await list.listAllDeliveryNotes({ limit: 50, offset: 0 });
    expect(page.total).toBe(5);
    expect(rows(page)).toEqual([
      ["LS-2026-003", "draft", "Rheinpixel GmbH", "AB-2026-002", null, null],
      [null, "draft", "Nordwerk Software GmbH", "AB-2026-001", null, null],
      ["LS-2026-003", "final", "Rheinpixel GmbH", "AB-2026-002", null, null],
      ["LS-2026-002", "final", "Rheinpixel GmbH", "AB-2026-002", null, "LS-2026-003"],
      ["LS-2026-001", "final", "Nordwerk Software GmbH", "AB-2026-001", "2026-10-07", null],
    ]);
    expect(page.data[4]).toMatchObject({ confirmationId: nordwerk.id, deliveryDate: "2026-10-05", issueDate: "2026-10-05" });
    expect(await list.deliveryNoteCount()).toBe(5);

    // Seiten über die Grenze zwischen Entwürfen und festgeschriebenen
    expect(rows(await list.listAllDeliveryNotes({ limit: 2, offset: 1 })).map((row) => row.slice(0, 2))).toEqual([
      [null, "draft"],
      ["LS-2026-003", "final"],
    ]);
    expect(rows(await list.listAllDeliveryNotes({ limit: 2, offset: 4 })).map((row) => row.slice(0, 2))).toEqual([["LS-2026-001", "final"]]);
  });

  it("sucht in Nummer, Kunde und Nummer der Auftragsbestätigung, auch in Entwürfen", async () => {
    const nordwerk = await createConfirmation("Nordwerk Software GmbH");
    const rheinpixel = await createConfirmation("Rheinpixel GmbH");
    await createFinalNote(nordwerk.id, "2026-10-05");
    await createFinalNote(rheinpixel.id, "2026-10-06");
    await notes.createDeliveryNoteDraft(actor, rheinpixel.id, "2026-10-07");

    const searchRows = async (search: string) => rows(await list.listAllDeliveryNotes({ search, limit: 50, offset: 0 })).map((row) => row.slice(0, 3));
    expect(await searchRows("ls-2026-001")).toEqual([["LS-2026-001", "final", "Nordwerk Software GmbH"]]);
    expect(await searchRows("rheinpixel")).toEqual([
      [null, "draft", "Rheinpixel GmbH"],
      ["LS-2026-002", "final", "Rheinpixel GmbH"],
    ]);
    expect(await searchRows("AB-2026-001")).toEqual([["LS-2026-001", "final", "Nordwerk Software GmbH"]]);
    expect((await list.listAllDeliveryNotes({ search: "gibt-es-nicht", limit: 50, offset: 0 })).total).toBe(0);
  });

  it("findet einen Entwurf über die Nummer seiner Auftragsbestätigung", async () => {
    await createConfirmation("Nordwerk Software GmbH");
    const rheinpixel = await createConfirmation("Rheinpixel GmbH");
    await notes.createDeliveryNoteDraft(actor, rheinpixel.id, "2026-10-07");

    const page = await list.listAllDeliveryNotes({ search: "ab-2026-002", limit: 50, offset: 0 });
    expect(rows(page).map((row) => row.slice(0, 3))).toEqual([[null, "draft", "Rheinpixel GmbH"]]);
    expect(page.total).toBe(1);
  });

  it("findet einen Korrekturentwurf über die Nummer, die er ersetzt, wie die Liste ihn nennt", async () => {
    const nordwerk = await createConfirmation("Nordwerk Software GmbH");
    const first = await createFinalNote(nordwerk.id, "2026-10-05");
    await createFinalNote((await createConfirmation("Rheinpixel GmbH")).id, "2026-10-06");
    await changes.correctDeliveryNote(actor, first, "2026-10-08");

    const page = await list.listAllDeliveryNotes({ search: "LS-2026-001", limit: 50, offset: 0 });
    expect(rows(page).map((row) => row.slice(0, 2))).toEqual([
      ["LS-2026-001", "draft"],
      ["LS-2026-001", "final"],
    ]);
    expect(page.total).toBe(2);
  });
});
