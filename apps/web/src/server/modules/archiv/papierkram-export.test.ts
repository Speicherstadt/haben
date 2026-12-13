import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../../../packages/import/test-fixtures/papierkram-export");
const fixture = (name: string) => readFileSync(join(fixtureDir, name));

function sampleZip(): Uint8Array {
  return zipSync({
    "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
    "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
    "CSVs/Belege.csv": fixture("Belege.csv"),
    "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
    "CSVs/Bankverbindungen.csv": fixture("Bankverbindungen.csv"),
    "CSVs/Kontoumsaetze.csv": fixture("Kontoumsaetze.csv"),
    "CSVs/Angebote.csv": fixture("Angebote.csv"),
    "CSVs/Lieferscheine.csv": fixture("Lieferscheine.csv"),
    "CSVs/Mahnungen.csv": fixture("Mahnungen.csv"),
    "Rechnungen/Rechnung_1001_Muster_Consulting_2026_01_05.pdf": strToU8("%PDF-1.4 invoice"),
    "Belege/301_1.pdf": strToU8("%PDF-1.4 expense-1"),
    "Belege/302_1.pdf": strToU8("%PDF-1.4 expense-2"),
    "Angebote/Angebot_A-1001_Muster_Consulting_2026-03-06.pdf": strToU8("%PDF-1.4 offer"),
    "Angebote/Angebot_A-1002_Beispiel_Bau_2026_03_10.pdf": strToU8("%PDF-1.4 offer-2"),
    "Lieferscheine/Lieferschein_LS-1001_Muster_Consulting_2026-03-10.pdf": strToU8("%PDF-1.4 delivery"),
    "Mahnungen/Mahnung_R-1002-M1_Beispiel_Bau_2026-07-17.pdf": strToU8("%PDF-1.4 dunning"),
  });
}

describe.skipIf(!testDatabaseUrl)("Papierkram-Export-Import (Postgres)", () => {
  let pk: typeof import("./papierkram-export.ts");
  let legacy: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    pk = await import("./papierkram-export.ts");
    legacy = await import("./legacy-open.ts");
  }, 90_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from archive_files`;
    });
    await leeren(
      sql,
    )`truncate legacy_dunning_files, legacy_dunnings, legacy_order_files, legacy_order_documents, legacy_bank_transactions, legacy_voucher_payments, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
  });

  it("legt Kontakte, Belege, Aufträge, Mahnungen, PDFs und Zahlungen an und zieht PDFs beim zweiten Lauf nach", async () => {
    const withoutPdf = zipSync({
      "CSVs/Kontakte.csv": fixture("Kontakte.csv"),
      "CSVs/Rechnungen.csv": fixture("Rechnungen.csv"),
      "CSVs/Belege.csv": fixture("Belege.csv"),
      "CSVs/Zahlungseingaenge.csv": fixture("Zahlungseingaenge.csv"),
      "CSVs/Angebote.csv": fixture("Angebote.csv"),
      "CSVs/Lieferscheine.csv": fixture("Lieferscheine.csv"),
      "CSVs/Mahnungen.csv": fixture("Mahnungen.csv"),
    });
    const preview = pk.pkSummary(pk.previewPapierkramExport(sampleZip()));
    expect(preview).toMatchObject({
      invoices: 3,
      expenses: 4,
      offers: 2,
      deliveryNotes: 1,
      dunnings: 1,
      withFile: 7,
      invoiceGross: 304_640,
      expenseGross: 69_766,
      paymentsGross: 259_019,
    });

    const first = await pk.startPapierkramExportImport("test-user", withoutPdf, "papierkram-2026-ohne-pdf.zip");
    expect(first).toMatchObject({ imported: 7, skipped: 0, files: 0, offers: 2, deliveryNotes: 1, dunnings: 1 });
    expect(await sql`select count(*)::int as n from lexoffice_voucher_files`).toEqual([{ n: 0 }]);
    expect(await sql`select count(*)::int as n from legacy_order_documents where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_dunnings where source = 'papierkram-export'`).toEqual([{ n: 1 }]);
    expect(await sql`select origin from legacy_order_files`).toEqual([]);
    expect(await sql`select total from legacy_dunnings`).toEqual([{ total: 25_840 }]);

    const sums = await sql`select
        coalesce(sum(gross) filter (where direction = 'einnahme'), 0)::int as invoice_gross,
        coalesce(sum(abs(gross)) filter (where direction = 'ausgabe'), 0)::int as expense_gross
      from lexoffice_vouchers where source = 'papierkram-export'`;
    expect(sums).toEqual([{ invoice_gross: preview.invoiceGross, expense_gross: preview.expenseGross }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: preview.paymentRows }]);

    const contacts = await sql`select name, kundennummer, telefon from contacts where name = 'Magentafarbener Mobilfunkanbieter'`;
    expect(contacts).toEqual([{ name: "Magentafarbener Mobilfunkanbieter", kundennummer: null, telefon: "+49301234567" }]);

    const second = await pk.startPapierkramExportImport("test-user", sampleZip(), "papierkram-2026.zip");
    expect(second).toMatchObject({ imported: 0, skipped: 7 });
    expect(second.files).toBeGreaterThanOrEqual(7);
    expect(await sql`select count(*)::int as n from lexoffice_voucher_files`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_order_files`).toEqual([{ n: 3 }]);
    expect(await sql`select distinct origin from legacy_order_files`).toEqual([{ origin: "import" }]);
    expect(await sql`select count(*)::int as n from legacy_dunning_files`).toEqual([{ n: 1 }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 4 }]);
    expect(await sql`select count(*)::int as n from legacy_bank_transactions where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    const bankAgain = await pk.startPapierkramExportImport("test-user", sampleZip(), "papierkram-2026-bank-nochmal.zip");
    expect(bankAgain.bankTransactions).toBe(3);
    expect(await sql`select count(*)::int as n from legacy_bank_transactions where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_order_documents where source = 'papierkram-export'`).toEqual([{ n: 3 }]);
    expect(await sql`select count(*)::int as n from legacy_dunnings where source = 'papierkram-export'`).toEqual([{ n: 1 }]);
  }, 30_000);

  it("liefert übernommene Belege für offene Posten (nicht Archiv-only)", async () => {
    const bytes = sampleZip();
    await pk.startPapierkramExportImport("test-user", bytes, "papierkram-2026.zip");
    const fromPk = (await sql`select count(*)::int as n from lexoffice_vouchers where source = 'papierkram-export'`)[0]!;
    expect(fromPk.n).toBe(7);
    // Quelle nicht wie sevdesk-export aus openLegacyItems ausgeschlossen
    const items = await legacy.openLegacyItems();
    expect(items.some((item) => item.source === "sevdesk-export")).toBe(false);
    const partial = items.find((item) => item.source === "papierkram-export" && item.number === "304");
    expect(partial).toBeTruthy();
  }, 30_000);

  it("hängt Zahlungszeilen aus einem späteren Jahres-ZIP an schon archivierte Belege (#3019)", async () => {
    const empty = "";
    const kontakte = [
      "Name;Kontaktart;Kunden-/Lieferantennr.;Straße (Post);PLZ (Post);Stadt (Post);Land (Post);Straße (Haus);PLZ (Haus);Stadt (Haus);Land;Website;E-Mail;Telefon;Fax;UStID;Notiz;Kontonummer;Bankname;BLZ;IBAN;BIC;SEPA-Mandatsreferenz;SEPA-Lastschrift akzeptiert;Anrede (Standardempfänger);Titel (Standardempfänger);Vorname (Standardempfänger);Nachname (Standardempfänger);E-Mail (Standardempfänger);Telefonnummer (Standardempfänger);Fax (Standardempfänger);Handynummer (Standardempfänger);Skype (Standardempfänger);Notiz (Standardempfänger)",
      [
        "Muster Consulting",
        "Kunde",
        "10001",
        "Musterstraße 1",
        "12345",
        "Musterstadt",
        "Deutschland",
        "Musterstraße 1",
        "12345",
        "Musterstadt",
        "Deutschland",
        empty,
        "info@muster.example",
        ...Array(21).fill(empty),
      ].join(";"),
      "",
    ].join("\n");
    const rechnungenHeader =
      "Rechnungsnr.;Betreff;Kunde;Land;Projekt;Kundennummer;Datum;Fälligkeitsdatum;Status;Typ;Netto;USt.;Brutto;Skonto;Bezahlt;letztes Bezahldatum;Notiz;Mahnungsdatum;Waren & Dienstleistungen\n";
    const belegeHeader =
      "Belegnummer;Gegenstand;Lieferant;Datum;Zahlungsfrist;Zahlung am;Status;Netto;USt.;Brutto;Privatanteil;Herkunftsort;Kategorien;Projekte;Projektkunden;Projektkunden-Nr;Zusatz;Notizen\n";
    const zahlungenHeader = "Buchung;Kundennummer;Rechnungsnummer;Belegnummer;Datum;Betrag\n";
    const year2025 = zipSync({
      "CSVs/Kontakte.csv": strToU8(kontakte),
      "CSVs/Rechnungen.csv": strToU8(
        `${rechnungenHeader}R-0001;;Muster Consulting;Deutschland;;10001;15.11.2025;29.11.2025;Unbezahlt;Rechnung;840,34;159,66;1.000,00;0,00;0,00;;;;\n`,
      ),
      "CSVs/Belege.csv": strToU8(belegeHeader),
      "CSVs/Zahlungseingaenge.csv": strToU8(`${zahlungenHeader}Zahlung zu R-0001;10001;R-0001;;2025-12-10;1.000,00\n`),
    });
    const year2026 = zipSync({
      "CSVs/Kontakte.csv": strToU8(kontakte),
      "CSVs/Rechnungen.csv": strToU8(rechnungenHeader),
      "CSVs/Belege.csv": strToU8(belegeHeader),
      "CSVs/Zahlungseingaenge.csv": strToU8(`${zahlungenHeader}Zahlung zu R-0001 (storniert);10001;R-0001;;2026-02-01;-1.000,00\n`),
    });

    await pk.startPapierkramExportImport("test-user", year2025, "papierkram-2025.zip");
    expect(await sql`select count(*)::int as n from lexoffice_vouchers where lexoffice_id = 'papierkram-export/invoice/R-0001'`).toEqual([{ n: 1 }]);
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 1 }]);

    const secondPreview = pk.pkSummary(pk.previewPapierkramExport(year2026));
    expect(secondPreview.warnings.some((w) => /Zahlungszeile.*ohne passenden Beleg/.test(w))).toBe(true);

    await pk.startPapierkramExportImport("test-user", year2026, "papierkram-2026.zip");
    expect(await sql`select count(*)::int as n from legacy_voucher_payments`).toEqual([{ n: 2 }]);
    expect(await sql`select amount::int as amount from legacy_voucher_payments order by date`).toEqual([{ amount: 100_000 }, { amount: -100_000 }]);

    // Stichtag nach dem Zahlungsstorno: Netto der Zeilen beider Jahre ergibt wieder den vollen offenen Betrag
    const items = await legacy.openLegacyItems("2026-06-30");
    const open = items.find((item) => item.source === "papierkram-export" && item.number === "R-0001");
    expect(open).toMatchObject({ open: 100_000, openKnown: true });
  }, 30_000);
});
