import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Ändert ein zweites Token den Entwurf jedes Mal zwischen Prüfung und Sperre, gibt finalizeExternalDraft nach drei
 * Versuchen auf (#3558): keine Endlosschleife, nichts festgeschrieben, keine Rechnungsnummer verbraucht. Die Änderung
 * steckt hinter dem Lesen in withDraftVersion, damit sie in jedem Versuch genau dort liegt.
 */

const lauf = vi.hoisted(() => ({ lesen: 0, aendern: null as null | ((id: string) => Promise<void>) }));

vi.mock("./draft-version.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./draft-version.ts")>();
  return {
    ...original,
    withDraftVersion: async (...args: Parameters<typeof original.withDraftVersion>) => {
      const gelesen = await original.withDraftVersion(...args);
      lauf.lesen++;
      await lauf.aendern?.(args[1]);
      return gelesen;
    },
  };
});

describe.skipIf(!testDatabaseUrl)("Festschreiben über die API bei ständig geändertem Entwurf (#3558)", () => {
  let rechnungen: typeof import("./index.ts");
  let external: typeof import("./external-finalize.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let contactId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    rechnungen = await import("./index.ts");
    external = await import("./external-finalize.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    lauf.lesen = 0;
    lauf.aendern = null;
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices, invoice_number_counters,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, bank, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank', true)`;
    const contacts = await import("../stammdaten/contacts.ts");
    contactId = (
      await contacts.createContact(actor, {
        name: "Erika Mustermann",
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "erika@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      } as never)
    ).id;
  }, 30_000);

  it("gibt nach drei Änderungen in Folge mit 422 auf, ohne festzuschreiben oder eine Nummer zu verbrauchen", async () => {
    const input = rechnungen.draftSchema.parse({
      contactId,
      issueDate: "2026-09-01",
      serviceFrom: "2026-09-01",
      serviceTo: null,
      paymentTermDays: 0,
      paymentMethod: "bereits_bezahlt",
      paidVia: "Abo",
      paidOn: "2026-09-01",
      format: "zugferd",
      note: "",
      taxTreatment: "kleinunternehmer",
      priceMode: "brutto",
      lines: [{ description: "Abo September 2026", quantity: 1000, unit: "Stk.", unitPrice: 1_990, taxRate: 0 }],
    });
    const { invoice: draft } = await rechnungen.createDraftForReference(actor, input, { externalSource: "abo", externalId: "A-7" });
    // Wie PATCH /rechnungen/{id} eines zweiten Tokens, jedes Mal nach der Prüfung; spätestens beim zehnten Mal abbrechen
    lauf.aendern = async (id) => {
      if (lauf.lesen > 10) throw new Error("Festschreiben wiederholt ohne Ende");
      await sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', 'api:00000000-0000-0000-0000-000000000002:Entwürfe', true)`;
        await tx`update invoices set note = ${`Änderung ${lauf.lesen}`} where id = ${id}`;
      });
    };

    const result = await external.finalizeExternalDraft("api:00000000-0000-0000-0000-000000000001:Abo", draft.id, {
      source: "abo",
      senden: false,
      umsatzStand: kleinunternehmerStand,
    });

    expect(result).toMatchObject({ ok: false, code: "unprocessable", message: expect.stringMatching(/mehrmals geändert/) });
    expect(lauf.lesen).toBe(3);
    expect((await rechnungen.getInvoice(draft.id))!.invoice).toMatchObject({ status: "draft", number: null, note: "Änderung 3" });
    expect(await sql`select * from invoice_number_counters`).toEqual([]);

    // Ändert danach niemand mehr, geht derselbe Entwurf mit der ersten freien Nummer durch
    lauf.aendern = null;
    const danach = await external.finalizeExternalDraft("api:00000000-0000-0000-0000-000000000001:Abo", draft.id, {
      source: "abo",
      senden: false,
      umsatzStand: kleinunternehmerStand,
    });
    expect(danach).toMatchObject({ ok: true, finalized: true, invoice: { number: expect.stringMatching(/0*1$/) } });
  }, 30_000);
});
