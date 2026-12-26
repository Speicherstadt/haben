import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserError } from "../../errors.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Buchungen mit vertipptem Jahr (1026 statt 2026): Neue lehnt das Hauptbuch ab, schon festgeschriebene stehen in keiner
 * Voranmeldung, bis sie storniert und mit richtigem Datum neu erfasst sind. Das Beispiel in allen Fällen: 1.190 € brutto am
 * 12.11.1026, daneben 119 € am 10.11.2026. Im November 2026 stehen erst 19 €, nach Storno und Neubuchung 209 € Steuer.
 */

const ACTOR = "test-user";
const HEUTE = "2026-12-05";
const FALSCH = "1026-11-12";
const RICHTIG = "2026-11-12";
const NOVEMBER = { year: 2026, month: 11 };
const FAELLE = [
  ["SKR03", "ist"],
  ["SKR03", "soll"],
  ["SKR04", "ist"],
  ["SKR04", "soll"],
] as const;
const MELDUNG = "Der 12.11.1026 liegt nicht zwischen dem 01.01.2000 und dem 31.12.2100, bitte das Jahr prüfen.";

describe.skipIf(!testDatabaseUrl)("Buchungen mit vertipptem Jahr (Postgres)", () => {
  let sql: postgres.Sql;
  let belege: typeof import("../belege/index.ts");
  let bank: typeof import("../bank/index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let auswertungen: typeof import("./index.ts");
  let abgleich: typeof import("./abgleich.ts");
  let zeitraum: typeof import("../umsatzsteuer/zeitraum.ts");
  let nr = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("../belege/index.ts");
    bank = await import("../bank/index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    auswertungen = await import("./index.ts");
    abgleich = await import("./abgleich.ts");
    zeitraum = await import("../umsatzsteuer/zeitraum.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate document_cancellations, vat_returns, vat_frequencies, annual_submissions, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoices, invoice_number_counters,
      contact_versions, contacts, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
  }

  async function beleg(datum: string, netto: number) {
    nr++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, nr % 256, Math.floor(nr / 256), 91]);
    const { id } = await belege.uploadDocument(ACTOR, { bytes, filename: `beleg-${nr}.jpg` });
    await belege.updateDocument(
      ACTOR,
      id,
      mitKontierung({
        supplierName: "Bürobedarf Muster",
        supplierUstId: "",
        invoiceNumber: `B-${nr}`,
        documentDate: datum,
        dueDate: null,
        category: "software",
        payment: "bank",
        note: "",
        privateShare: 0,
        reverseCharge: null,
        amounts: [{ taxRate: 1900, net: netto, tax: (netto * 19) / 100 }],
      }),
    );
    await belege.bookDocument(ACTOR, id);
    return id;
  }

  async function entwurf(datum: string, netto: number) {
    const contact = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "a@b.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return invoices.createDraft(ACTOR, {
      contactId: contact.id,
      issueDate: datum,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Beratung", quantity: 1000, unit: "Psch." as const, unitPrice: netto, taxRate: 1900 as const }],
    });
  }
  const rechnung = async (datum: string, netto: number) =>
    (await invoices.finalizeInvoice(ACTOR, (await entwurf(datum, netto)).id, kleinunternehmerStand, { nullsatz: true })).id;
  /** Bar bezahlt: Bei Ist entsteht die Steuer damit, bei Soll ändert es nichts */
  const bezahlen = (invoiceId: string, date: string, amount: number) => bank.createCashInvoiceEntry(ACTOR, { invoiceId, date, amount }, HEUTE);

  /**
   * So steht ein Vorgang da, den eine frühere Version mit vertipptem Jahr festgeschrieben hat; heute lässt er sich nicht mehr
   * so buchen, deshalb ohne Trigger umdatiert
   */
  async function vertippen(id: string) {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update journal_entries set date = ${FALSCH} where source_id = ${id}`;
      await tx`update documents set document_date = ${FALSCH} where id = ${id}`;
      await tx`update invoices set issue_date = ${FALSCH}, service_date = null where id = ${id}`;
    });
  }

  const steuer = async () => {
    const { kz66, ...figures } = await umsatzsteuer.computeVatFigures(NOVEMBER);
    return { kz66, umsatzsteuer: Math.round((figures.kz81 * 19) / 100), jahr: await zeitraum.yearTax(2026) };
  };
  const hinweise = async () =>
    (await auswertungen.monatsVorpruefung(NOVEMBER, HEUTE)).hinweise.filter((h) => h.text.includes("Voranmeldung:")).map((h) => [h.tone, h.link, h.text]);
  const journal = async () => (await sql`select 1 from journal_entries`).length;

  describe("Neue Buchungen lehnt das Hauptbuch ab", () => {
    it("freie Buchung: nichts gebucht, die Meldung nennt den Tag", async () => {
      await firma("SKR03", "ist");
      const buchen = (date: string) =>
        buchhaltung.createManualEntry(
          ACTOR,
          {
            date,
            description: "Umbuchung",
            lines: [
              { account: "4980", debit: 11_900, credit: 0 },
              { account: "1890", debit: 0, credit: 11_900 },
            ],
          },
          "2101-06-01",
        );
      await expect(buchen(FALSCH)).rejects.toThrow(MELDUNG);
      await expect(buchen(FALSCH)).rejects.toBeInstanceOf(UserError);
      await expect(buchen("1999-12-31")).rejects.toThrow("31.12.1999");
      await expect(buchen("2101-01-01")).rejects.toThrow("01.01.2101");
      expect(await journal()).toBe(0);
      await buchen("2000-01-01");
      expect(await journal()).toBe(1);
    });

    it.each(FAELLE)("Ausgangsrechnung: bleibt Entwurf ohne Nummer (%s, %s)", async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung);
      const { id } = await entwurf(FALSCH, 100_000);
      await expect(invoices.finalizeInvoice(ACTOR, id, kleinunternehmerStand, { nullsatz: true })).rejects.toThrow(MELDUNG);
      expect(await sql`select status, number from invoices where id = ${id}`).toEqual([{ status: "draft", number: null }]);
      expect(await journal()).toBe(0);
    });
  });

  describe("Schon festgeschriebene: stornieren und neu erfassen", () => {
    it.each(FAELLE)(
      "Eingangsbeleg: Kz 66 erst 19 €, danach 209 € (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        await beleg("2026-11-10", 10_000);
        const alt = await beleg(RICHTIG, 100_000);
        await vertippen(alt);
        expect(await steuer()).toEqual({ kz66: 1_900, umsatzsteuer: 0, jahr: -1_900 });

        await belege.cancelDocument(ACTOR, alt, {}, HEUTE);
        expect(await steuer()).toEqual({ kz66: 1_900, umsatzsteuer: 0, jahr: -1_900 });
        await beleg(RICHTIG, 100_000);
        expect(await steuer()).toEqual({ kz66: 20_900, umsatzsteuer: 0, jahr: -20_900 });
        expect(await zeitraum.offeneZeitraeume(HEUTE)).toEqual([NOVEMBER]);
      },
      60_000,
    );

    it.each(FAELLE)(
      "Ausgangsrechnung: Umsatzsteuer erst 19 €, danach 209 € (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        await bezahlen(await rechnung("2026-11-10", 10_000), "2026-11-10", 11_900);
        const alt = await rechnung(RICHTIG, 100_000);
        await vertippen(alt);
        expect(await steuer()).toEqual({ kz66: 0, umsatzsteuer: 1_900, jahr: 1_900 });

        await invoices.cancelInvoice(ACTOR, alt, HEUTE);
        expect(await steuer()).toEqual({ kz66: 0, umsatzsteuer: 1_900, jahr: 1_900 });
        await bezahlen(await rechnung(RICHTIG, 100_000), RICHTIG, 119_000);
        expect(await steuer()).toEqual({ kz66: 0, umsatzsteuer: 20_900, jahr: 20_900 });
        expect(abgleich.abweichungen((await abgleich.vatAbgleich({ year: 2026, month: 12 })).zeilen)).toEqual([]);
      },
      60_000,
    );

    it.each(FAELLE)(
      "freie Buchung: der Storno steht am selben Tag (%s, %s)",
      async (kontenrahmen, versteuerung) => {
        await firma(kontenrahmen, versteuerung);
        const [privat, erloese] = kontenrahmen === "SKR03" ? ["1800", "8400"] : ["2100", "4400"];
        const buchen = (date: string) =>
          buchhaltung.createManualEntry(
            ACTOR,
            {
              date,
              description: "Verkauf an privat",
              lines: [
                { account: privat, debit: 119_000, credit: 0 },
                { account: erloese, debit: 0, credit: 119_000, taxCode: "USt19" },
              ],
            },
            HEUTE,
          );
        const alt = await buchen(RICHTIG);
        const [{ source_id }] = (await sql`select source_id from journal_entries where id = ${alt}`) as unknown as [{ source_id: string }];
        await vertippen(source_id);
        expect(await steuer()).toMatchObject({ umsatzsteuer: 0, jahr: 0 });
        const storno = await buchhaltung.reverseManualEntry(ACTOR, alt, undefined, HEUTE);
        expect(await sql`select date::text from journal_entries where id = ${storno}`).toEqual([{ date: FALSCH }]);
        await buchen(RICHTIG);
        expect(await steuer()).toMatchObject({ umsatzsteuer: 19_000, jahr: 19_000 });
      },
      60_000,
    );
  });

  it("die Vorprüfung nennt die Buchung, bis sie storniert ist", async () => {
    await firma("SKR03", "soll");
    await beleg("2026-11-10", 10_000);
    const alt = await beleg(RICHTIG, 100_000);
    expect(await hinweise()).toEqual([]);
    await vertippen(alt);
    const { vorpruefungAdresse } = await import("../../../lib/vorpruefung-ziel.ts");
    const [hinweis] = (await auswertungen.monatsVorpruefung(NOVEMBER, HEUTE)).hinweise;
    expect(vorpruefungAdresse(hinweis!, NOVEMBER)).toBe("/buchungen?jahr=1026&monat=11");
    expect((await buchhaltung.loadJournal(1026, 11)).map((b) => b.date)).toEqual([FALSCH]);
    expect(await buchhaltung.loadJournal(26, 11)).toEqual([]);
    expect(await hinweise()).toEqual([
      ["warn", "/buchungen", "Die Buchung vom 12.11.1026 steht in keiner Voranmeldung: Storniere sie und erfasse sie mit richtigem Datum neu."],
    ]);
    await belege.cancelDocument(ACTOR, alt, {}, HEUTE);
    expect(await hinweise()).toEqual([]);

    const rechnungAlt = await rechnung(RICHTIG, 100_000);
    await vertippen(rechnungAlt);
    expect(await hinweise()).toHaveLength(1);
    await invoices.cancelInvoice(ACTOR, rechnungAlt, HEUTE);
    expect(await hinweise()).toEqual([]);
  }, 60_000);
});
