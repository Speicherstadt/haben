import { readSevdeskExport } from "@haben/import";
import { strToU8 } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixture, innerZip, zip } from "../../../../../../packages/import/src/sevdesk/export/testzip.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const STAPEL = "EXTF_Buchungsstapel_20240101_20241231.csv";
const [kopf, spalten, rechnung, ausgabe] = new TextDecoder().decode(fixture("buchhaltung-2.0/extf-buchungsstapel-auszug.csv")).split("\n") as string[];

describe.skipIf(!testDatabaseUrl)("sevDesk-Export: Belegbild-Ergänzung (Postgres)", () => {
  let dbMod: typeof import("../../db/index.ts");
  let ergaenzung: typeof import("./sevdesk-export-ergaenzung.ts");
  let open: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    dbMod = await import("../../db/index.ts");
    ergaenzung = await import("./sevdesk-export-ergaenzung.ts");
    open = await import("./legacy-open.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'soll', 'einzelunternehmen')`;
  });

  it("meldet konkurrierende Bildreferenzen für denselben Beleg nur einmal ohne doppelten Hinweis (#1107)", async () => {
    const [imp] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk') returning id`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('invoice/1', ${imp!.id}, 'sevdesk', 'invoice', 'einnahme', 'XX-1111111111', '2024-01-15', 'paid', 'Musterkunde', 8403, 1597, 10000, '[]', '[]', '{"document":null}'::jsonb)`;
    const konkurrierend = ausgabe!.replace(";1111111111111111112;", ";XX-1111111111;");
    const bytes = zip({
      [STAPEL]: strToU8([kopf, spalten, rechnung, konkurrierend].join("\n")),
      "DATEV_Rechnungsausgang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang.xml")),
      "DATEV_Rechnungseingang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungseingang.xml")),
    });
    const parsed = readSevdeskExport(bytes, { kontenrahmen: "SKR03" });
    if (!parsed.ok) throw new Error(parsed.reason);
    const result = await ergaenzung.sevdeskExportErgaenzung(dbMod.db, parsed.export, [2024]);
    expect(result.bilder).toEqual([]);
    const mehrdeutig = result.hinweise.filter((h) => /XX-1111111111.*mehrdeutig/i.test(h));
    expect(mehrdeutig).toHaveLength(1);
    expect(new Set(result.hinweise).size).toBe(result.hinweise.length);
  });

  it("lässt offene Ausgangsrechnung mit DATEV-PDF und offenen Ausgabebeleg mit DATEV-Bild zur Übernahme zu (#1107)", async () => {
    const [imp] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk') returning id`;
    const [ausgang] = await sql<{ id: string }[]>`
      insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('invoice/10', ${imp!.id}, 'sevdesk', 'invoice', 'einnahme', 'RE-10', '2024-12-01', 'open', 'Kunde', 8403, 1597, 10000,
              '[{"rate":1900,"net":8403,"tax":1597}]'::jsonb, '[]', '{"taxRule":{"id":"1"},"document":null}'::jsonb) returning id`;
    const [eingang] = await sql<{ id: string }[]>`
      insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('voucher/20', ${imp!.id}, 'sevdesk', 'purchaseinvoice', 'ausgabe', 'EB-20', '2024-12-01', 'open', 'Lieferant', 8403, 1597, 10000,
              '[{"rate":1900,"net":8403,"tax":1597}]'::jsonb, '[]', '{"creditDebit":"C","document":null}'::jsonb) returning id`;
    await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${ausgang!.id}, 'datev-export', 're-10.pdf', 'application/pdf', ${"1".repeat(64)}, 10),
             (${eingang!.id}, 'datev-export', 'eb-20.jpg', 'image/jpeg', ${"2".repeat(64)}, 10)`;
    const items = await open.openLegacyItems("2024-12-31");
    expect(items.find((item) => item.id === ausgang!.id)).toMatchObject({ blocker: null });
    expect(items.find((item) => item.id === eingang!.id)).toMatchObject({ blocker: null });
  });
});
