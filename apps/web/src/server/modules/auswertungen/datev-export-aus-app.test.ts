import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Personenkonten vergibt und schreibt der DATEV-Export nur für den Aufruf aus Haben (Kopfzeile X-Haben-Export, im Modul
 * `festhalten`). Ohne sie liest er nur.
 */
describe.skipIf(!testDatabaseUrl)("DATEV-Export schreibt nur für den Aufruf aus Haben (Postgres)", () => {
  let datev: typeof import("./datev-export.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const jetzt = new Date(2026, 9, 4);
  const aufruf = { id: actor, role: "inhaber" as const };
  const ausHaben = { ...aufruf, festhalten: true };

  beforeAll(async () => {
    sql = await setupTestDb();
    datev = await import("./datev-export.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate datev_exports, datev_personenkonten, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
              datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE136695976', 'BY',
              'DE89370400440532013000', 'soll', 'SKR03', '29098', '55003')`;
    await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003", personenkontenAb: 2026 }, new Date(2026, 0, 1));
  });

  async function rechnung(debitorNr?: number) {
    const kunde = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
      ...(debitorNr ? { debitorNr } : {}),
    });
    const draft = await invoices.createDraft(actor, {
      contactId: kunde.id,
      issueDate: "2026-05-02",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std." as const, unitPrice: 100_00, taxRate: 1900 as const }],
    });
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  const geschrieben = async () => {
    const [stand] = await sql`select (select count(*) from contacts where debitor_nr is not null)::int as nummern,
      (select count(*) from datev_personenkonten)::int as fest, (select count(*) from datev_exports)::int as exporte`;
    return { ...stand };
  };

  it.each([
    ["ohne Nummer am Kontakt", undefined, 0],
    ["mit noch nicht festgeschriebener Nummer", 10001, 1],
  ])("%s: ein Aufruf nicht aus Haben wird abgelehnt und schreibt nichts", async (_fall, debitorNr, nummern) => {
    await rechnung(debitorNr);
    const fehler = await datev.datevExport(2026, jetzt, aufruf).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(datev.DatevExportError);
    expect((fehler as Error).message).toContain("Lade den Stapel einmal in Haben");
    expect(await geschrieben()).toEqual({ nummern, fest: 0, exporte: 0 });
  });

  it("aus Haben vergibt und schreibt er fest; danach liefert auch ein anderer Aufruf denselben Stapel und schreibt nichts", async () => {
    await rechnung();
    const ausDerApp = await datev.datevExport(2026, jetzt, ausHaben);
    expect(await geschrieben()).toEqual({ nummern: 1, fest: 1, exporte: 1 });
    const gelesen = await datev.datevExport(2026, jetzt, aufruf);
    expect(Buffer.from(gelesen.bytes).equals(Buffer.from(ausDerApp.bytes))).toBe(true);
    expect(await geschrieben()).toEqual({ nummern: 1, fest: 1, exporte: 1 });
  });
});
