import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * #2705: Stornierte Belege sollen aus den Summen des Jahresabgleichs fallen. Die letzte Rechnungsnummer
 * bleibt davon unberührt: Eine einmal vergebene Rechnungsnummer ist verbraucht (§ 14 Abs. 4 Nr. 4 UStG),
 * auch wenn der Beleg danach storniert wurde. Wer die nächste Nummer nach der angezeigten Nummer vergibt,
 * würde sonst eine bereits verwendete Nummer ein zweites Mal vergeben.
 */
describe.skipIf(!testDatabaseUrl)("Umzug: stornierte Belege und die letzte Rechnungsnummer (#2705)", () => {
  let lexoffice: typeof import("./umzug-abgleich.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = await import("./umzug-abgleich.ts");

    const [importRow] = await sql<{ id: string }[]>`
      insert into lexoffice_imports (status, progress, finished_at)
      values ('fertig', '{}'::jsonb, now())
      returning id`;
    const taxes = JSON.stringify([{ rate: 1900, net: 10000, tax: 1900 }]);
    const raw = '{"taxConditions":{"taxType":"gross"}}';
    await sql`
      insert into lexoffice_vouchers
        (lexoffice_id, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      values
        ('storno/010', ${importRow!.id}, 'invoice', 'einnahme', '2026-010', '2026-03-05', 'paid', 10000, 1900, 11900, ${taxes}::jsonb, '[]'::jsonb, ${raw}::jsonb),
        ('storno/011', ${importRow!.id}, 'invoice', 'einnahme', '2026-011', '2026-03-20', 'voided', 10000, 1900, 11900, ${taxes}::jsonb, '[]'::jsonb, ${raw}::jsonb)`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("lässt die Nummer eines stornierten Belegs in der letzten Rechnungsnummer stehen", async () => {
    const year = (await lexoffice.reconciliation()).years.find((y) => y.year === 2026)!;
    expect(year.lastInvoiceNumber).toBe("2026-011");
  });
});
