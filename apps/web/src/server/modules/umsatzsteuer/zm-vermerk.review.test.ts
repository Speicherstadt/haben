import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`);

/** Review zu #2727: Der Vermerk zählt wie die erste Echtübermittlung, auch im Jahresabgleich und in der Schnellsuche */
describe.skipIf(!testDatabaseUrl)("Zusammenfassende Meldung: Abgabe vermerkt, Abgleich und Schnellsuche (Postgres)", () => {
  let zm: typeof import("./zm.ts");
  let vermerk: typeof import("./zm-vermerk.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let search: typeof import("../../functions/search-query.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const q3 = { year: 2026, month: 43 };
  let contactId = "";

  beforeAll(async () => {
    process.env.HABEN_EVATR = "off";
    sql = await setupTestDb();
    zm = await import("./zm.ts");
    vermerk = await import("./zm-vermerk.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    search = await import("../../functions/search-query.ts");
  }, 30_000);

  afterAll(async () => {
    delete process.env.HABEN_EVATR;
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate zm_filings, zm_submissions, vat_return_submissions, vat_returns, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE136695976', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Donaublick GmbH",
      strasse: "Ring 1",
      plz: "1010",
      ort: "Wien",
      land: "AT",
      email: "a@b.example",
      ustId: "ATU12345678",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    contactId = contact.id;
  }

  async function rechnung(issueDate: string, net: number) {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "reverse_charge",
      exemptionReason: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch." as const, unitPrice: net, taxRate: 0 }],
    });
    return invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
  }

  const vermerken = async () =>
    vermerk.vermerkeZmAbgabe(
      actor,
      q3,
      {
        filedOn: "2026-10-19",
        kennung: "et9k3m2x7q4w8z1a",
        zeilen: (await zm.zmOverview(q3)).zeilen,
        file: { bytes: pdf("Übermittlungsprotokoll ZM"), filename: "ZM_2026_Q3_Protokoll.pdf" },
      },
      "2026-10-20",
    );

  // Vermerkt sind 1.000 € sonstige Leistungen; eine spätere Rechnung im Quartal über 250 € hebt Kz 21 im Journal auf
  // 1.250 €. Solange keine Berichtigung gesendet ist, weicht der Stand beim BZSt ab (§ 18a Abs. 10 UStG), und der
  // Jahresabgleich muss das zeigen wie nach einer Übermittlung aus Haben.
  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "%s, %s: der Jahresabgleich prüft auch ein Quartal, dessen Meldung nur vermerkt ist",
    async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung);
      await rechnung("2026-07-10", 100_000);
      await vermerken();
      const zmZeilen = async () => (await abgleich.abgleichJahr(2026, "2026-12-31")).zeilen.filter((z) => z.posten.startsWith("Gesendete ZM"));
      expect(await zmZeilen()).toEqual([]);
      await rechnung("2026-09-20", 25_000);
      expect(await zmZeilen()).toEqual([
        {
          bereich: "ustva",
          zeitraum: "2026-Q3",
          posten: "Gesendete ZM, sonstige Leistungen gegen Kz 21",
          journal: 125_000,
          quelle: 100_000,
          gegen: "laut ZM",
          schluessel: "zm:2026-Q3:S",
        },
      ]);
    },
    60_000,
  );

  // Maßgeblicher Stand je Zeitraum ist die letzte erfolgreiche Übermittlung, sonst der letzte Versuch (#1038). Der Vermerk
  // zählt wie eine Übermittlung: Ein gescheiterter Versuch davor ist nicht mehr der Stand, und ohne Versuch gibt es den Treffer trotzdem.
  it("die Schnellsuche zeigt ein vermerktes Quartal als abgegeben, nicht den gescheiterten Versuch davor", async () => {
    await firma("SKR03", "soll");
    await rechnung("2026-07-10", 100_000);
    const { id } = await vermerken();
    const treffer = async () => (await search.runCommandPaletteSearch("Q3 2026", "inhaber")).zmSubmissions.hits.map((z) => [z.id, z.month, z.kind, z.ok]);
    expect(await treffer()).toEqual([[id, 43, "vermerk", true]]);
    expect((await search.runCommandPaletteSearch("2026", "inhaber")).zmSubmissions.hits[0]?.createdAt).toBeInstanceOf(Date);
    await sql.begin(async (t) => {
      await t`set local session_replication_role = replica`;
      await t`insert into zm_submissions (year, month, zeilen, kind, ok, code, message, request_xml, response_xml, server_response_xml, created_at)
        values (2026, 43, '[]', 'send', false, 610001, 'Fehler', '', '', '', '2026-10-18')`;
    });
    expect(await treffer()).toEqual([[id, 43, "vermerk", true]]);
  }, 60_000);
});
