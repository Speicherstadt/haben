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

  /** `ohneAbzug`: § 13b mit 0 % abziehbarer Vorsteuer, damit auch Regelbesteuerten eine Zahllast bleibt */
  async function erwerb(documentDate: string, net: number, kost1Id: string, ohneAbzug = false) {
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
        category: ohneAbzug ? "software" : "wareneinkauf",
        payment: "bank",
        note: "",
        reverseCharge: ohneAbzug ? "eu" : "ig_erwerb",
        ...(ohneAbzug && { serviceFrom: documentDate, vorsteuerAnteil: 0 }),
        amounts: [{ taxRate: 1900, net, tax: (net * 19) / 100 }],
        positions: [{ category: ohneAbzug ? "software" : "wareneinkauf", taxRate: 1900, net, kost1Id }],
      } as never),
    );
    await documents.bookDocument(actor, id);
  }

  /** Zwei Betriebe, Beratung als Rückfall; gibt die KOST1 des Ladens zurück */
  async function zweiBetriebe(kleinunternehmer = true): Promise<string> {
    await leeren(
      sql,
    )`truncate annual_submissions, year_closings, vat_return_filings, vat_return_submissions, vat_returns, vat_frequencies, vat_extensions, write_offs,
      allocations, bank_transactions, bank_imports, bank_accounts, external_imports, journal_lines, journal_entries, document_amounts, document_splits, documents,
      cost_centers, betriebe, company cascade`;
    await sql`insert into company (id, name, rechtsform, mehrere_betriebe, kontenrahmen, versteuerung, kleinunternehmer)
      values (1, 'Testfirma', 'einzelunternehmen', true, 'SKR03', 'ist', ${kleinunternehmer})`;
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    await sql`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Beratung', 'gewerbe', true, 'test')`;
    const [laden] = await sql`insert into betriebe (name, einkunftsart, is_fallback, created_by) values ('Laden', 'gewerbe', false, 'test') returning id`;
    const [kost] =
      await sql`insert into cost_centers (dimension, code, name, betrieb_id, created_by) values ('kost1', 'KLA', 'KLA', ${laden!.id}, 'test') returning id`;
    return kost!.id as string;
  }

  /** Voranmeldung mit den berechneten Werten vermerkt und am selben Tag bezahlt */
  async function abgegeben(period: { year: number; month: number }, am: string, zahlung: number, kz39 = 0) {
    const entwurf = await vat.saveDraft(actor, period, { mode: "berechnet" });
    expect({ kz83: entwurf.kz83, kz39: entwurf.kz39 }).toEqual({ kz83: zahlung, kz39 });
    const file = { bytes: new TextEncoder().encode("%PDF-1.4\n%%EOF\n"), filename: "p.pdf" };
    await vermerk.vermerkeAbgabe(actor, entwurf.id, { filedOn: am, transferTicket: `et4171betr${++lauf}`, kz83: zahlung, file }, "2026-12-28");
    await bank.allocate(actor, { kind: "ustva", transactionId: await abbuchung(am, zahlung), vatReturnId: entwurf.id, amount: -zahlung } as never);
  }

  /** Kleinunternehmer; Erwerb 1.000 € des Ladens, Q3 vermerkt und bezahlt */
  async function drittesQuartal(frequency: "keine" | "vierteljaehrlich"): Promise<string> {
    const kost1Id = await zweiBetriebe();
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency });
    await erwerb("2026-09-15", 100_000, kost1Id);
    await abgegeben({ year: 2026, month: 43 }, "2026-10-12", 19_000);
    return kost1Id;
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

  // Angerechnet wird im letzten eingestellten Zeitraum (dauerfrist.ts), nicht im Quartal danach
  it.each([true, false])(
    "Sondervorauszahlung im Juni angerechnet, ab Juli befreit (Kleinunternehmer: %s): Der Laden zahlt genau seine Zahllast",
    async (ku) => {
      const kost1Id = await zweiBetriebe(ku);
      await zeitraum.saveFrequency(actor, { year: 2025, fromMonth: 1, frequency: ku ? "keine" : "monatlich" });
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "monatlich" });
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 7, frequency: "keine" });
      await erwerb("2025-09-15", 100_000, kost1Id, !ku);
      await abgegeben({ year: 2025, month: ku ? 43 : 9 }, "2025-10-10", 19_000);
      await sql`insert into vat_extensions (year, active, sondervorauszahlung) values (2026, true, 10000)`;
      await bank.allocate(actor, { kind: "sondervorauszahlung", transactionId: await abbuchung("2026-02-05", 10_000), amount: -10_000 } as never);
      await erwerb("2026-06-15", 100_000, kost1Id, !ku);
      await abgegeben({ year: 2026, month: 6 }, "2026-08-10", 9_000, 10_000);
      if (ku) {
        await erwerb("2026-09-15", 10_000, kost1Id);
        await abgegeben({ year: 2026, month: 43 }, "2026-10-12", 1_900);
      }
      const { betriebe } = (await auswertung.betriebeUstZahlungen(2026))!;
      const soll = ku ? 20_900 : 19_000;
      expect(betriebe.map((b) => [b.name, b.zahllast, b.gezahlt - b.erstattet])).toEqual([
        ["Beratung", 0, 0],
        ["Laden", soll, soll],
      ]);
    },
  );
});
