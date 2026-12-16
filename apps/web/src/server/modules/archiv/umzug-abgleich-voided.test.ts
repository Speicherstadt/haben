import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * #2705: Eine Berichtigung in Lexware Office erzeugt zwei Belege mit derselben Nummer – das stornierte
 * Original (`voided`) und die Korrektur. In den Summen des Jahresabgleichs und in Kz 66 darf nur die
 * Korrektur zählen; die Belegliste zeigt beide weiterhin mit ihrem Status.
 */
describe.skipIf(!testDatabaseUrl)("Umzug: stornierte Belege im Jahresabgleich (#2705)", () => {
  let lexoffice: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-umsatzsteuer.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-umsatzsteuer.ts")) };

    const [importRow] = await sql<{ id: string }[]>`
      insert into lexoffice_imports (status, progress, finished_at)
      values ('fertig', '{}'::jsonb, now())
      returning id`;
    const original = JSON.stringify([{ rate: 1900, net: 10000, tax: 1900 }]);
    const korrektur = JSON.stringify([{ rate: 1900, net: 8000, tax: 1520 }]);
    const raw = '{"taxConditions":{"taxType":"gross"}}';
    await sql`
      insert into lexoffice_vouchers
        (lexoffice_id, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      values
        ('berichtigung/original', ${importRow!.id}, 'purchaseinvoice', 'ausgabe', 'RE-2705', '2026-03-10', 'voided', 10000, 1900, 11900, ${original}::jsonb, '[]'::jsonb, ${raw}::jsonb),
        ('berichtigung/korrektur', ${importRow!.id}, 'purchaseinvoice', 'ausgabe', 'RE-2705', '2026-03-12', 'paid', 8000, 1520, 9520, ${korrektur}::jsonb, '[]'::jsonb, ${raw}::jsonb)`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("zählt nur die Korrektur in Ausgaben und Kz 66; die Belegliste zeigt das stornierte Original weiter", async () => {
    const year = (await lexoffice.reconciliation()).years.find((y) => y.year === 2026)!;
    expect(year.ausgaben).toMatchObject({ count: 1, net: 8000, tax: 1520 });
    expect(year.vat.find((m) => m.month === "2026-03")?.kz66).toBe(1520);

    const { vouchers } = await lexoffice.legacyVouchersForPeriod({
      period: "2026",
      direction: "alle",
      search: "",
      withPayments: true,
      limit: 50,
    });
    expect(vouchers.map((v) => [v.number, v.status])).toEqual([
      ["RE-2705", "voided"],
      ["RE-2705", "paid"],
    ]);
  });
});
