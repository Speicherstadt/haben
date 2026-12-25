import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sperrtest } from "../../testdaten/test-banksperren.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Belege neben einem Vorgang, der denselben Kontakt ändert (#4049): Beide sperren den Kontakt vor dem ersten Schreiben und
 * damit vor der Audit-Kette. Sonst hält der Beleg die Kette und braucht über den Fremdschlüssel den Kontakt, den der andere
 * hält, während der auf die Kette wartet, und Postgres bricht einen der beiden mit 40P01 ab.
 */
describe.skipIf(!testDatabaseUrl)("Belege neben einer Vergabe von Personenkonten (Postgres, #4049)", () => {
  let sql: postgres.Sql;
  let rechnungen: typeof import("./index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  const actor = "test-user";
  const kontakt = (name: string, kundennummer: string) => ({
    ...{ kundennummer, name, strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE", email: "", ustId: "", iban: "", leitwegId: "" },
    defaultFormat: null,
  });
  const lines = [{ description: "Beratung", quantity: 1000, unit: "Std." as const, unitPrice: 10_000, taxRate: 1900 as const }];
  let a: string;
  let b: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_amounts, documents, delivery_notes, delivery_note_drafts, delivery_note_number_counters,
      order_confirmations, order_confirmation_number_counters, quote_lines, quotes, quote_number_counters, invoice_lines, invoices,
      invoice_number_counters, journal_lines, journal_entries, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY', 'DE89370400440532013000')`;
    a = (await stammdaten.createContact(actor, kontakt("A GmbH", "1001"))).id;
    b = (await stammdaten.createContact(actor, kontakt("B GmbH", "1002"))).id;
  }, 30_000);

  /** Wie beim DATEV-Export: Nummern für beide Kontakte, `b` als zweiter */
  const vergeben = () =>
    stammdaten.vergibPersonenkonten(
      actor,
      [a, b].map((contactId) => ({ contactId, rolle: "debitor" as const })),
    );
  const nummern = async () => (await sql`select debitor_nr from contacts order by name`).map((c) => c.debitor_nr);
  const rechnungsentwurf = async () => {
    const daten = {
      contactId: b,
      issueDate: "2026-03-02",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd" as const,
      note: "",
      lines,
    };
    return (await rechnungen.createDraft(actor, daten)).id;
  };
  const rechnungFestschreiben = (id: string) => rechnungen.finalizeInvoice(actor, id, kleinunternehmerStand);
  const angebotsentwurf = async () => {
    const daten = { contactId: b, issueDate: "2026-03-02", validUntil: "2026-03-31", serviceFrom: null, serviceTo: null, note: "", lines };
    return (await rechnungen.createQuoteDraft(actor, daten)).id;
  };
  const lieferscheinentwurf = async () => {
    const daten = { contactId: b, lines: [{ description: "Ware", quantity: 1000, unit: "Stk." }] } as never;
    return (await rechnungen.createFreeDeliveryNoteDraft(actor, "2026-10-05", daten)).id;
  };

  /** Bereitet einen Beleg an `b` vor und liefert das Festschreiben */
  const belege: Record<string, () => Promise<() => Promise<unknown>>> = {
    "Freier Lieferschein": async () => {
      const id = await lieferscheinentwurf();
      return () => rechnungen.finalizeDeliveryNote(actor, id);
    },
    "Direkte Auftragsbestätigung": async () => {
      const eingabe = rechnungen.directConfirmationSchema.parse({ contactId: b, issueDate: "2026-10-02", lines });
      return () => rechnungen.createOrderConfirmation(actor, eingabe, "2026-10-02", { id: crypto.randomUUID() });
    },
    // Erst die zweite Nummer: Die erste legt den Kreis des Kunden an und sperrt den Kontakt damit schon vor der Kette
    "Rechnung mit Zähler je Kunde": async () => {
      await sql`update company set invoice_counter_per_customer = true, invoice_number_format = '{KUNDENNR}-{NR}' where id = 1`;
      await rechnungFestschreiben(await rechnungsentwurf());
      const id = await rechnungsentwurf();
      return () => rechnungFestschreiben(id);
    },
    "Angebot mit Zähler je Kunde": async () => {
      await sql`update company set quote_counter_per_customer = true, quote_number_format = 'AN-{KUNDENNR}-{NR}' where id = 1`;
      await rechnungen.finalizeQuote(actor, await angebotsentwurf());
      const id = await angebotsentwurf();
      return () => rechnungen.finalizeQuote(actor, id);
    },
  };

  it.each(Object.keys(belege))(
    "%s und Vergabe laufen beide durch",
    async (art) => {
      const festschreiben = await belege[art]!();
      const { gleichzeitig, protokoll } = sperrtest(sql);
      expect(await gleichzeitig(protokoll, festschreiben, vergeben)).toEqual([]);
      expect(await nummern()).toEqual([10_000, 10_001]);
    },
    30_000,
  );

  it("Eingangsbeleg mit neuem Lieferanten und Vergabe laufen beide durch", async () => {
    const eingang = await import("../belege/index.ts");
    await sql`update contacts set is_supplier = true`;
    const { id } = await eingang.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), filename: "beleg.jpg" });
    const angaben = {
      ...{ supplierName: "B GmbH", supplierUstId: "", supplierContactId: b, invoiceNumber: "R-1", documentDate: "2026-09-15", dueDate: null },
      ...{ category: "software" as const, payment: "bank" as const, note: "", amounts: [{ taxRate: 1900 as const, net: 100_00, tax: 19_00 }] },
    };
    const { gleichzeitig, protokoll } = sperrtest(sql);
    expect(await gleichzeitig(protokoll, () => eingang.updateDocument(actor, id, mitKontierung(angaben)), vergeben)).toEqual([]);
    expect(await sql`select supplier_contact_id from documents where id = ${id}`).toEqual([{ supplier_contact_id: b }]);
  }, 30_000);

  it("Lieferschein und Änderung am selben Kontakt laufen beide durch", async () => {
    const festschreiben = await belege["Freier Lieferschein"]!();
    const { gleichzeitig, protokoll } = sperrtest(sql);
    expect(await gleichzeitig(protokoll, festschreiben, () => stammdaten.updateContact(actor, b, kontakt("B neu GmbH", "1002")))).toEqual([]);
    expect(await sql`select name from contacts where id = ${b}`).toEqual([{ name: "B neu GmbH" }]);
  }, 30_000);

  // Mit einer schwächeren Sperre als „for update“ in lockLedgerAccounts bräche hier eines der beiden ab
  it("Vergabe und neuer Rechnungsentwurf laufen beide durch", async () => {
    const { gleichzeitig, protokoll } = sperrtest(sql);
    expect(await gleichzeitig(protokoll, vergeben, rechnungsentwurf)).toEqual([]);
    expect(await nummern()).toEqual([10_000, 10_001]);
    expect(await sql`select contact_id from invoices`).toEqual([{ contact_id: b }]);
  }, 30_000);
});
