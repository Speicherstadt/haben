import { sql as query } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

type Plan = {
  "Relation Name"?: string;
  "Actual Loops": number;
  Plans?: Plan[];
};

function belegsuchen(plan: Plan): number[] {
  const treffer = plan["Relation Name"] === "lexoffice_vouchers" && plan["Actual Loops"] > 1 ? [plan["Actual Loops"]] : [];
  return [...treffer, ...(plan.Plans ?? []).flatMap(belegsuchen)];
}

describe.skipIf(!testDatabaseUrl)("DATEV-Jahresabgleich mit sevDesk-Belegen (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);

  afterAll(() => sql?.end());

  it("gleicht Belegnummern gesammelt ab und zählt Treffer, verkürzte Nummern und fehlende Belege", async () => {
    const [lauf] = await sql<{ id: string }[]>`insert into lexoffice_imports (status, progress, source)
      values ('fertig', '{}'::jsonb, 'sevdesk') returning id`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, raw)
      select 'invoice/' || n, 'sevdesk', ${lauf!.id}, 'invoice', 'einnahme',
        case when n = 1800 then 'RE-1' when n <= 300 then 'RE-' || n when n <= 600 then 'T.Ä-' || n else 'ALT-' || n end,
        '2025-03-10', 'paid', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
      from generate_series(1, 1800) n`;
    const [datei] = await sql<{ id: string }[]>`insert into archive_files (kind, filename, sha256, mime_type, size)
      values ('datev', 'EXTF_2025.csv', repeat('a', 64), 'text/csv', 64) returning id`;
    await sql`insert into datev_bookings (file_id, row, date, amount, side, account, contra_account, voucher_field1, raw)
      select ${datei!.id}, n, '2025-03-10', 11900, 'H', '1200', '70001',
        case when n <= 300 then 're-' when n <= 600 then 't-' else 'FEHLT-' end || n, '{}'::jsonb
      from generate_series(1, 862) n`;
    await sql`analyze lexoffice_vouchers`;
    await sql`analyze datev_bookings`;

    const { datevBookingCounts, datevBookingCountsSql } = await import("./datev-abgleich.ts");
    const { ohneJit } = await import("../../db/ohne-jit.ts");
    expect(await datevBookingCounts("SKR03")).toEqual(new Map([[2025, { total: 862, unmatched: 262, withoutNumber: 0, fromOtherExport: 0 }]]));
    const [zeile] = await ohneJit((tx) =>
      tx.execute<{ "QUERY PLAN": [{ Plan: Plan }] }>(query`explain (analyze, buffers, format json) ${datevBookingCountsSql("SKR03")}`),
    );
    expect(belegsuchen(zeile!["QUERY PLAN"][0].Plan)).toEqual([]);
  }, 30_000);
});
