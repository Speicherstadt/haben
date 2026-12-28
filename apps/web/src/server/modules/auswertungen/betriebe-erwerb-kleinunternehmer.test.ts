import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

describe.skipIf(!testDatabaseUrl)("Erwerb als Kleinunternehmer je Betrieb (Postgres, #4171)", { timeout: 60_000 }, () => {
  let auswertung: typeof import("./betriebe-ust-zahlungen.ts");
  let ansicht: typeof import("./betriebe-umsatzsteuer.ts");
  let bank: typeof import("../bank/index.ts");
  let documents: typeof import("../belege/documents.ts");
  let vat: typeof import("../umsatzsteuer/vat.ts");
  let vermerk: typeof import("../umsatzsteuer/vermerk.ts");
  let zeitraum: typeof import("../umsatzsteuer/zeitraum.ts");
  let sql: postgres.Sql;
  const actor = "erwerb-4171";
  let lauf = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertung = await import("./betriebe-ust-zahlungen.ts");
    ansicht = await import("./betriebe-umsatzsteuer.ts");
    bank = await import("../bank/index.ts");
    documents = await import("../belege/documents.ts");
    vat = await import("../umsatzsteuer/vat.ts");
    vermerk = await import("../umsatzsteuer/vermerk.ts");
    zeitraum = await import("../umsatzsteuer/zeitraum.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function abbuchung(datum: string, betrag: number) {
    const [jahr, monat, tag] = datum.split("-");
    const t = `${tag}.${monat}.${jahr!.slice(2)}`;
    const zweck = `Zahlung ${++lauf}`;
    const csv = `"Girokonto";"DE89 3704 0044 0532 0130 00"\n\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n"${t}";"${t}";"Gebucht";"Finanzamt";"Testfirma";"${zweck}";"Ausgang";"DE02100100100006820101";"-${(betrag / 100).toFixed(2).replace(".", ",")}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `ust-${lauf}.csv` }, null);
    return (await sql`select id from bank_transactions where purpose = ${zweck}`)[0]!.id as string;
  }

  async function erwerb(documentDate: string, net: number, kost1Id: string) {
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, ++lauf]),
      filename: `erwerb-${lauf}.jpg`,
    });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Hollandse Hardware B.V.",
        supplierUstId: "NL123456789B01",
        invoiceNumber: `NL-${lauf}`,
        documentDate,
        dueDate: null,
        category: "wareneinkauf",
        payment: "bank",
        note: "",
        reverseCharge: "ig_erwerb",
        amounts: [{ taxRate: 1900, net, tax: (net * 19) / 100 }],
        positions: [{ category: "wareneinkauf", taxRate: 1900, net, kost1Id }],
      } as never),
    );
    await documents.bookDocument(actor, id);
  }

  /** Kleinunternehmer, zwei Betriebe; Erwerb 1.000 € des Ladens (nicht Rückfall), Q3 vermerkt und bezahlt */
  async function drittesQuartal(frequency: "keine" | "vierteljaehrlich") {
    await leeren(
      sql,
    )`truncate annual_submissions, year_closings, vat_return_filings, vat_return_submissions, vat_returns, vat_frequencies, vat_extensions, write_offs,
      allocations, bank_transactions, bank_imports, bank_accounts, external_imports, journal_lines, journal_entries, document_amounts, document_splits, documents,
      cost_centers, betriebe, company cascade`;
    await sql`insert into company (id, name, rechtsform, mehrere_betriebe, kontenrahmen, versteuerung, kleinunternehmer)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'SKR03', 'ist', true)`;
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    await sql`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Beratung', 'gewerbe', true, 'test')`;
    const [laden] = await sql`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Laden', 'gewerbe', false, 'test') returning id`;
    const [kost] =
      await sql`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', 'KLA', 'KLA', ${laden!.id}, 'test') returning id`;
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency });
    await erwerb("2026-09-15", 100_000, kost!.id);
    const entwurf = await vat.saveDraft(actor, { year: 2026, month: 43 }, { mode: "berechnet" });
    const file = { bytes: new TextEncoder().encode("%PDF-1.4\n%%EOF\n"), filename: "p.pdf" };
    await vermerk.vermerkeAbgabe(actor, entwurf.id, { filedOn: "2026-10-08", transferTicket: `et4171betr${lauf}`, kz83: 19_000, file }, "2026-11-02");
    await bank.allocate(actor, { kind: "ustva", transactionId: await abbuchung("2026-10-12", 19_000), vatReturnId: entwurf.id, amount: -19_000 } as never);
    return kost!.id as string;
  }

  it.each(["vierteljaehrlich", "keine"] as const)(
    "%s: 190,00 € aus dem Erwerb des Ladens sind seine Zahllast, gezahlt mit dem dritten Quartal",
    async (frequency) => {
      await drittesQuartal(frequency);
      const { betriebe } = (await auswertung.betriebeUstZahlungen(2026))!;
      expect(betriebe.map((b) => [b.name, b.zahllast, b.gezahlt - b.erstattet])).toEqual([
        ["Beratung", 0, 0],
        ["Laden", 19_000, 19_000],
      ]);
    },
  );

  it.each(["vierteljaehrlich", "keine"] as const)("%s: die Abschlusszahlung 19,00 € für den Erwerb im Dezember trägt der Laden", async (frequency) => {
    await erwerb("2026-12-15", 10_000, await drittesQuartal(frequency));
    const steuer = { art: "ust", jahr: 2026, posten: "steuer" };
    await bank.allocate(actor, { kind: "steuer", transactionId: await abbuchung("2027-07-20", 1_900), amount: -1_900, steuer } as never);
    const { betriebe } = (await auswertung.betriebeUstZahlungen(2027))!;
    expect(betriebe.map((b) => [b.name, b.gezahlt - b.erstattet])).toEqual([
      ["Beratung", 0],
      ["Laden", 1_900],
    ]);
  });

  it("befreit: Die Ansicht je Betrieb beginnt mit demselben Quartal wie /umsatzsteuer", async () => {
    await drittesQuartal("keine");
    expect(await ansicht.betriebeUstStandardzeitraum(2026, { year: 2026, month: 11 })).toEqual({ year: 2026, month: 43 });
  });
});
