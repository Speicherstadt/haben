import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Aus Lexoffice übernommene Rechnung zu 0 % (#3407): Lexoffice „vatfree“ ist auch Kleinunternehmer oder steuerfrei nach § 4,
 * deshalb bleibt 0 % einer übernommenen Rechnung ohne Kennzahl („frei“, Hinweis der Vorprüfung) und geht nicht in Kz 87
 * (§ 12 Abs. 3 UStG), weder mit der Zahlung bei Ist noch mit einem Forderungsausfall bei Soll.
 */

function dkbCsv(rows: string[][]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  return new TextEncoder().encode(`${header + columns + rows.map((r) => r.map((c) => `"${c}"`).join(";")).join("\n")}\n`);
}

const PDF = new TextEncoder().encode("%PDF-1.4\n% RE-0 aus Lexoffice\n%%EOF\n");

describe.skipIf(!testDatabaseUrl)("Übernommene Rechnung zu 0 % ohne Kz 87 (Postgres, #3407)", { timeout: 60_000 }, () => {
  let legacy: typeof import("./legacy-open.ts");
  let bank: typeof import("../bank/index.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let storage: typeof import("../../storage.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    legacy = await import("./legacy-open.ts");
    bank = await import("../bank/index.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, invoice_lines,
      invoices, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contact_versions, contacts, company, seals, audit_log, audit_chain cascade`;
    await sql`insert into lexoffice_imports (status, progress) values ('fertig', ${JSON.stringify({ phase: "fertig" })}::jsonb)`;
  });

  /** Offene Rechnung aus Lexoffice über 4.000 € zu 0 %, übernommen */
  async function uebernommen(kontenrahmen: string, versteuerung: string) {
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
    const [row] = await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status,
        contact_name, net, tax, gross, taxes, categories, payment, raw)
      values ('lexoffice', ${crypto.randomUUID()}, (select id from lexoffice_imports limit 1), 'invoice', 'einnahme', 'RE-0', '2026-09-20',
        '2026-09-20', 'open', 'Nordwerk Software GmbH', 400_000, 0, 400_000, ${JSON.stringify([{ rate: 0, net: 400_000, tax: 0 }])}::jsonb, '[]'::jsonb,
        ${JSON.stringify({ status: "openRevenue", openAmount: 400_000, paidDate: null, items: [] })}::jsonb,
        ${JSON.stringify({ address: { name: "Nordwerk Software GmbH" } })}::jsonb)
      returning id`;
    const sha = await storage.storeFile(PDF);
    await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${row!.id}, 'pdf', 'RE-0.pdf', 'application/pdf', ${sha}, ${PDF.byteLength})`;
    return (await legacy.takeOverLegacyItem(actor, row!.id)).id;
  }

  /** Steuerschlüssel der Buchungen zur Rechnung außer der Eröffnung */
  const schluessel = async (invoiceId: string) =>
    (
      await sql`select distinct l.tax_code from journal_lines l join journal_entries e on e.id = l.entry_id
        where l.tax_code is not null and e.date >= '2026-10-01' and (e.source_id = ${invoiceId}
          or e.source_id in (select id from allocations where invoice_id = ${invoiceId}) or e.source_id in (select id from write_offs where invoice_id = ${invoiceId}))`
    ).map((r) => r.tax_code);

  /** Je Quelle der Rechnung, ob sie als 0 % ohne Kennzahl markiert ist: Die Seite zeigt sie dann nicht unter Kz 87 */
  const ohneKennzahl = (f: Awaited<ReturnType<typeof figures.computeVatFigures>>, invoiceId: string) =>
    f.revenue.filter((r) => r.invoiceId === invoiceId).map((r) => r.ohneKennzahl === true);

  it.each(["SKR03", "SKR04"])("Ist (%s): die Zahlung trägt 0 % ohne Kennzahl, nicht Kz 87", async (kontenrahmen) => {
    const id = await uebernommen(kontenrahmen, "ist");
    await bank.importStatement(
      actor,
      {
        bytes: dkbCsv([
          ["05.10.26", "05.10.26", "Gebucht", "Nordwerk Software GmbH", "Testfirma", "RE-0", "Eingang", "DE02100100100006820101", "4.000,00", "", "", ""],
        ]),
        filename: "a.csv",
      },
      null,
    );
    const [tx] = await sql`select id from bank_transactions`;
    await bank.allocate(actor, { kind: "invoice", transactionId: tx!.id, invoiceId: id, amount: 400_000 });
    expect(await schluessel(id)).toEqual(["frei"]);
    const f = await figures.computeVatFigures({ year: 2026, month: 10 });
    expect(f).toMatchObject({ kz87: 0, steuerfrei: 400_000 });
    expect(ohneKennzahl(f, id)).toEqual([true]);
  });

  it.each(["SKR03", "SKR04"])("Soll (%s): der Forderungsausfall mindert Kz 87 nicht und meldet keine Kz 50", async (kontenrahmen) => {
    const id = await uebernommen(kontenrahmen, "soll");
    await bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, date: "2026-10-05" });
    expect(await schluessel(id)).toEqual(["frei"]);
    const f = await figures.computeVatFigures({ year: 2026, month: 10 });
    expect(f).toMatchObject({ kz87: 0, kz50: 0, steuerfrei: -400_000 });
    expect(ohneKennzahl(f, id)).toEqual([true]);
  });
});
