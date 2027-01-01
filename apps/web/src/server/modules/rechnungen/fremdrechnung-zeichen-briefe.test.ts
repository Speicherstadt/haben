import { startvorlage, unprintableCharacter } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { pdfText } from "./test-pdf-text.ts";

/*
 * Briefe zu einer Rechnung, deren festgeschriebene Nummer das PDF nicht setzen kann, etwa aus einem Fremdsystem übernommen,
 * bevor Haben solche Zeichen beim Übernehmen meldete (#4418): Mahnung, Übersicht offener Rechnungen, Vereinbarung über
 * Ratenzahlung und Lieferschein. „東“ hat in keiner Schrift des Containers eine Glyphe; wo eine Systemschrift es setzt, entfallen
 * die Tests.
 */

const SYSTEMSCHRIFT_SETZT_ES = (await unprintableCharacter("東")) === null;

describe.skipIf(!testDatabaseUrl || SYSTEMSCHRIFT_SETZT_ES)("Briefe zu einer Rechnung mit nicht druckbarer Nummer (Postgres)", () => {
  let rechnungen: typeof import("./index.ts");
  let dunning: typeof import("./dunning.ts");
  let foreign: typeof import("./fremdrechnung.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  let contactId: string;
  let invoiceId: string;
  const actor = "test-user";
  const today = "2026-10-15";
  const nummer = "2026-東";

  beforeAll(async () => {
    sql = await setupTestDb({ echtePdf: true });
    rechnungen = await import("./index.ts");
    dunning = await import("./dunning.ts");
    foreign = await import("./fremdrechnung.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const kunde = (name = "Beispiel GmbH") => ({
    kundennummer: "10001",
    name,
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

  beforeEach(async () => {
    await leeren(sql)`truncate delivery_notes, delivery_note_drafts, delivery_note_number_counters, installment_plans, dunnings, write_offs,
      allocations, cash_entries, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company, letterhead_profiles, beleg_layouts cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'soll')`;
    ({ id: contactId } = await contacts.createContact(actor, kunde()));
    const angaben = { number: "2026-007", issueDate: "2026-09-01", dueDate: "2026-09-15", contactId, taxes: [{ rate: 1900, net: 400_000, tax: 76_000 }] };
    const original = new TextEncoder().encode("%PDF-1.7\n% Original aus dem Fremdsystem\n");
    ({ id: invoiceId } = await foreign.adoptForeignInvoice(actor, angaben, original, kleinunternehmerStand));
    // Stand vor #4418: Heute lehnt Haben die Nummer beim Übernehmen ab
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update invoices set number = ${nummer}, external_id = ${nummer}, buyer_order_reference = 'PO-東' where id = ${invoiceId}`;
    });
  });

  const mahnung = (over: Record<string, unknown> = {}) => ({
    invoiceId,
    level: 1 as const,
    dueDate: "2026-10-25",
    fee: 0,
    flatFee: false,
    interest: null,
    intro: "Bitte zahlen.",
    closing: "",
    ...over,
  });
  const mahnen = async (over: Record<string, unknown> = {}) =>
    (await dunning.loadDunningPdf((await dunning.createDunning(actor, mahnung(over), today)).id))!.pdf;

  /** Ohne pdftotext bleibt, dass das PDF überhaupt entsteht */
  function erwarteText(pdf: Uint8Array, ...texte: string[]) {
    expect(Buffer.from(pdf.subarray(0, 5)).toString("latin1")).toBe("%PDF-");
    const blatt = pdfText(pdf);
    if (blatt !== null) for (const text of texte) expect(blatt).toContain(text);
  }

  it("Mahnung und ihr Entwurf nennen die Rechnung mit Ersatzzeichen", async () => {
    erwarteText((await dunning.dunningDraftPdf(mahnung(), today)).pdf, "2026-□", "Beispiel GmbH");
    erwarteText(await mahnen(), "zur Rechnung 2026-□ vom 01.09.2026", "Beispiel GmbH");
    expect(await sql`select level from dunnings`).toEqual([{ level: 1 }]);
  }, 30_000);

  it("steht das Zeichen im Namen des Kontakts, nennt der Fehler ihn und nichts wird gespeichert, bis man ihn dort ändert", async () => {
    await contacts.updateContact(actor, contactId, kunde("東京 GmbH"));
    const imNamen = "Es steht in „東京 GmbH“ (Anschrift des Empfängers).";
    await expect(mahnen()).rejects.toThrow(imNamen);
    await expect(rechnungen.offeneRechnungenPdf(contactId, today)).rejects.toThrow(imNamen);
    expect(await sql`select level from dunnings`).toEqual([]);
    await contacts.updateContact(actor, contactId, kunde("Tokio GmbH"));
    erwarteText(await mahnen(), "2026-□", "Tokio GmbH");
  }, 30_000);

  it("Mahnung mit eigenem Layout ebenso", async () => {
    const layouts = await import("../stammdaten/layouts.ts");
    const layout = await layouts.createLayout(actor, { name: "Eigene Mahnung", art: "mahnung", source: startvorlage("mahnung") });
    if (!("id" in layout)) throw new Error("Rückfrage statt Anlegen");
    await layouts.assignLayout(actor, "mahnung", { kind: "eigen", id: layout.id });
    erwarteText(await mahnen(), "2026-□", "Beispiel GmbH");
  }, 60_000);

  it("Übersicht offener Rechnungen ebenso", async () => {
    erwarteText((await rechnungen.offeneRechnungenPdf(contactId, today))!.pdf, "Rechnung 2026-□", "4.760,00", "Beispiel GmbH");
  }, 30_000);

  it("Vereinbarung über Ratenzahlung ebenso", async () => {
    const installments = ["2026-11-02", "2026-12-01"].map((dueDate) => ({ dueDate, amount: 238_000 }));
    const { id } = await rechnungen.ratenzahlungVereinbaren(actor, { invoiceId, installments }, today);
    erwarteText((await rechnungen.loadRatenzahlungPdf(id))!.pdf, "zu Rechnung 2026-□", "Rate 1 von 2", "Beispiel GmbH");
  }, 30_000);

  it("Lieferschein zur Rechnung und sein Entwurf ebenso", async () => {
    const { id } = await rechnungen.createInvoiceDeliveryNoteDraft(actor, invoiceId, today);
    await rechnungen.updateFreeDeliveryNoteDraft(actor, id, {
      issueDate: today,
      deliveryDate: "2026-09-01",
      note: "",
      deliveryAddress: null,
      contactId,
      recipient: null,
      lines: [{ description: "Dichtungssatz", itemNumber: "ET-1042", quantity: 2000, unit: "Stk." }],
    });
    erwarteText((await rechnungen.deliveryNoteFile(id)).pdf, "2026-□ (01.09.2026)", "PO-□", "Dichtungssatz");
    await rechnungen.finalizeDeliveryNote(actor, id);
    erwarteText((await rechnungen.deliveryNoteFile(id)).pdf, "2026-□ (01.09.2026)", "PO-□", "Beispiel GmbH");
  }, 30_000);
});
