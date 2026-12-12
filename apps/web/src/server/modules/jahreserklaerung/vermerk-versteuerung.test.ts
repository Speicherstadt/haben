import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Fall aus #2232: Eine GmbH oder UG vermerkt die Umsatzsteuererklärung nach dem Jahresabschluss. Der Vermerk vergleicht
 * mit der Versteuerung, die für das Jahr gilt. Eine unbezahlte Rechnung über 1.000 € netto schuldet nach Soll 190 €
 * (§ 13 Abs. 1 Nr. 1 Buchst. a UStG), nach Ist nichts (Buchst. b, § 20 UStG); wer nach vereinnahmten Entgelten erklärt
 * hat, obwohl Haben nach Soll rechnet, bestätigt die Abweichung.
 */
describe.skipIf(!testDatabaseUrl)("Jahreserklärungen: Vermerk der Umsatzsteuer im abgeschlossenen Jahr nach Ist und Soll (Postgres)", () => {
  let jahresvermerk: typeof import("./vermerk.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const TODAY = "2026-10-02";

  beforeAll(async () => {
    sql = await setupTestDb();
    jahresvermerk = await import("./vermerk.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate annual_submissions, year_closings, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Beispielfirma Nordlicht', 'Hafenstraße 5', '20457', 'Hamburg', 'buchhaltung@example.com', '+49 40 1', '22/113/10010',
              'DE123456789', 'HH', 'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  /** Unbezahlte Rechnung vom November 2025 über 1.000 € netto zu 19 % */
  async function unbezahlteRechnung() {
    const kunde = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Kunde GmbH",
      strasse: "Kundenweg 1",
      plz: "20095",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@kunde.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await invoices.createDraft(actor, {
      contactId: kunde.id,
      issueDate: "2025-11-05",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Stk.", unitPrice: 100_000, taxRate: 1900 }],
    });
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  const vermerk = (abweichungBestaetigt: boolean) =>
    jahresvermerk.vermerkeJahresabgabe(
      actor,
      "ust",
      2025,
      {
        filedOn: "2026-07-20",
        transferTicket: "UST123456789",
        amount: 0,
        note: "Umsatzsteuererklärung nach vereinnahmten Entgelten über Mein ELSTER abgegeben.",
        abweichungBestaetigt,
      },
      TODAY,
    );

  it("gmbh, SKR04, soll: 190 € gerechnet, der Vermerk über 0 € verlangt die Bestätigung und hält die Abweichung fest", async () => {
    await sql`update company set rechtsform = 'gmbh', kontenrahmen = 'SKR04', versteuerung = 'soll' where id = 1`;
    await unbezahlteRechnung();
    await sql`insert into year_closings (year) values (2025)`;
    await expect(vermerk(false)).rejects.toThrow(/Abweichung prüfen/);
    await vermerk(true);
    const [zeile] = await sql`select figures from annual_submissions where form = 'ust'`;
    expect(zeile?.figures).toMatchObject({
      amount: 0,
      berechnet: 19_000,
      abweichung: -19_000,
      abweichungBestaetigt: true,
      gerechnet: { base19: 100_000, tax19: 19_000, abschluss: 19_000 },
    });
  });

  it("ug, SKR03, ist: nichts vereinnahmt, der Vermerk über 0 € braucht keine Bestätigung", async () => {
    await sql`update company set rechtsform = 'ug', kontenrahmen = 'SKR03', versteuerung = 'ist' where id = 1`;
    await unbezahlteRechnung();
    await sql`insert into year_closings (year) values (2025)`;
    await vermerk(false);
    const [zeile] = await sql`select figures from annual_submissions where form = 'ust'`;
    expect(zeile?.figures).toMatchObject({ amount: 0, gerechnet: { base19: 0, tax19: 0, abschluss: 0 } });
    expect(zeile?.figures).not.toHaveProperty("abweichung");
  });
});
