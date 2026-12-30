import type { TaxTreatment } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Rechnungen im One-Stop-Shop (#3657): festschreiben, buchen, stornieren und was sie sperrt. Sätze und Konten prüft
 * packages/core/src/oss.test.ts, PDF und E-Rechnung packages/dokumente/src/oss.test.ts.
 */
describe.skipIf(!testDatabaseUrl)("Rechnung im One-Stop-Shop (Postgres, #3657)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let schwelle: typeof import("./eu-schwelle.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let abgleich: typeof import("../auswertungen/abgleich-beleg.ts");
  const actor = "oss";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    schwelle = await import("./eu-schwelle.ts");
    contacts = await import("../stammdaten/contacts.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    abgleich = await import("../auswertungen/abgleich-beleg.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  interface Firma {
    kontenrahmen?: "SKR03" | "SKR04";
    versteuerung?: "ist" | "soll";
    ossSeit?: string | null;
    ohneSchwelle?: boolean;
  }
  /** Leere Bücher und ein Privatkunde in Wien; ohne Angabe nimmt die Firma seit Juli teil und hat auf die Schwelle verzichtet */
  async function start({ kontenrahmen = "SKR03", versteuerung = "ist", ossSeit = "2026-07-01", ohneSchwelle = true }: Firma = {}): Promise<string> {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, invoice_lines,
      invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, kontenrahmen, versteuerung,
        oss_seit, oss_ohne_schwelle)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${kontenrahmen}, ${versteuerung}, ${ossSeit}, ${ohneSchwelle})`;
    const kunde = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Leopold Beispiel",
      strasse: "Musterring 4",
      plz: "1010",
      ort: "Wien",
      land: "AT",
      email: "leopold@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return kunde.id;
  }

  const eingabe = (contactId: string, { taxTreatment = "oss_lieferung" as TaxTreatment, taxRate = 2000, leistung = "2026-09-20", netto = 10_000 } = {}) => ({
    contactId,
    issueDate: "2026-09-20",
    serviceFrom: leistung,
    serviceTo: leistung,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    taxTreatment,
    taxDetails: { exemption: null, ancillary: null, foreignPlace: { country: "AT", noForeignVat: false }, assetDisposal: false },
    lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: netto, taxRate }],
  });
  const entwurf = async (contactId: string, angaben: Parameters<typeof eingabe>[1] = {}) => (await invoices.createDraft(actor, eingabe(contactId, angaben))).id;
  const festschreiben = (id: string) => invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
  const salden = async () =>
    Object.fromEntries(
      (await sql`select account, sum(debit - credit)::int as saldo from journal_lines group by account having sum(debit - credit) <> 0`).map((z) => [
        z.account,
        z.saldo,
      ]),
    );

  it.each([
    ["SKR03", "ist", "oss_lieferung", "8320", "1767"],
    ["SKR03", "soll", "oss_leistung", "8331", "1728"],
    ["SKR04", "ist", "oss_leistung", "4331", "3798"],
    ["SKR04", "soll", "oss_lieferung", "4320", "3817"],
  ] as const)(
    "%s/%s %s: bucht mit 20 %% aus Österreich, die Voranmeldung nennt nur das Entgelt",
    async (kontenrahmen, versteuerung, taxTreatment, erloese, steuer) => {
      const kunde = await start({ kontenrahmen, versteuerung });
      const final = await festschreiben(await entwurf(kunde, { taxTreatment }));
      expect(final).toMatchObject({ net: 10_000, tax: 2_000, gross: 12_000 });
      expect(await salden()).toMatchObject({ [erloese]: -10_000, [steuer]: -2_000 });
      const zahlen = await figures.computeVatFigures({ year: 2026, month: 9 });
      expect(zahlen).toMatchObject({ kz45: 10_000, kz81: 0, kz86: 0 });
      // Für die Schwelle des Folgejahres zählt der Umsatz mit
      expect((await schwelle.euSchwellenStand(2026)).laufend.schwelle).toBe(10_000);
      // Der Abgleich vergleicht Netto und Steuer der Rechnung mit genau diesen Konten
      expect(await abgleich.belegZeilen(2026)).toEqual([]);

      await invoices.cancelInvoice(actor, final.id, "2026-09-21");
      expect(await salden()).toEqual({});
    },
  );

  it("sperrt ohne Teilnahme, vor ihrem Beginn und unter der Schwelle ohne Verzicht", async () => {
    const probleme = async (firma: Firma, angaben = {}) => invoices.finalizeIssues(await entwurf(await start(firma), angaben));
    expect(await probleme({})).toEqual([]);
    expect(await probleme({ ossSeit: null })).toEqual([expect.stringContaining("seit wann du am One-Stop-Shop teilnimmst")]);
    expect(await probleme({ ossSeit: "2026-10-01" })).toEqual([expect.stringContaining("erst seit 01.10.2026")]);
    expect(await probleme({ ohneSchwelle: false })).toEqual([expect.stringContaining("gilt die deutsche Umsatzsteuer")]);
    // Schon die Rechnung, die überschreitet, liegt im Land des Kunden; genau 10.000,00 € noch nicht
    expect(await probleme({ ohneSchwelle: false }, { netto: 1_000_000 })).toHaveLength(1);
    expect(await probleme({ ohneSchwelle: false }, { netto: 1_000_001 })).toEqual([]);
  });

  it("nimmt nur Sätze des Verbrauchslands und fremde Sätze nur im One-Stop-Shop", async () => {
    const kunde = await start();
    expect(await invoices.finalizeIssues(await entwurf(kunde, { taxRate: 1900 }))).toEqual([expect.stringContaining("kein Umsatzsteuersatz in AT")]);
    expect(await invoices.finalizeIssues(await entwurf(kunde, { taxRate: 490 }))).toEqual([]);
    const satz = (taxTreatment: TaxTreatment, taxRate: number) => invoices.draftSchema.safeParse(eingabe(kunde, { taxTreatment, taxRate })).success;
    expect([satz("oss_lieferung", 2000), satz("regulaer", 1900), satz("regulaer", 2000), satz("oss_lieferung", 1234)]).toEqual([true, true, false, false]);
  });

  it("nimmt fremde Sätze nicht in direkten Auftragsbestätigungen", () => {
    const bestaetigung = (taxRate: number) =>
      invoices.directConfirmationSchema.safeParse({
        contactId: "00000000-0000-4000-8000-000000000000",
        lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 10_000, taxRate }],
      }).success;
    expect([bestaetigung(1900), bestaetigung(2000)]).toEqual([true, false]);
  });

  // § 3a Abs. 5 Satz 4 und § 3c Abs. 4 Satz 2 UStG: Nach dem Verzicht liegt der Ort ab dem ersten Umsatz beim Kunden
  it("fragt nach einem Verzicht auf die Schwelle vor jeder Rechnung mit deutscher Steuer zurück", async () => {
    const deutsch = async (firma: Firma) => {
      const kunde = await start(firma);
      const angaben = eingabe(kunde, { taxTreatment: "regulaer", taxRate: 1900 });
      const euConsumer = { isPrivateCustomer: true, supplyKind: "electronic_or_distance" as const };
      return (await invoices.createDraft(actor, { ...angaben, taxDetails: { ...angaben.taxDetails, foreignPlace: null, euConsumer } })).id;
    };
    const id = await deutsch({});
    await expect(festschreiben(id)).rejects.toMatchObject({ name: "EuSchwelleError", verzicht: true, teilnahme: true, laufend: 0, rechnung: 10_000 });
    expect((await schwelle.euSchwellenStand(2026)).stufe).toBe("verzicht");
    const bestaetigt = { euSchwelle: { vorjahr: 0, laufend: 0, rechnung: 10_000 } };
    expect((await invoices.finalizeInvoice(actor, id, kleinunternehmerStand, bestaetigt)).status).toBe("final");

    // Ohne Verzicht oder vor der Teilnahme bleibt es unter der Schwelle bei deutscher Steuer
    expect((await festschreiben(await deutsch({ ohneSchwelle: false }))).status).toBe("final");
    expect((await festschreiben(await deutsch({ ossSeit: "2026-10-01" }))).status).toBe("final");
    expect((await schwelle.euSchwellenStand(2025)).stufe).toBe("keine");
    expect((await schwelle.euSchwellenStand(2027)).stufe).toBe("verzicht");
  });
});
