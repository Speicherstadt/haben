import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Offene Abschlagsrechnungen aus dem Altprogramm (Postgres, #4520)", () => {
  let legacy: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    legacy = await import("./legacy-open.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it.each(["lexoffice", "sevdesk", "fastbill"])("stehen mit Grund bei den offenen Posten und lassen sich nicht übernehmen (%s)", async (source) => {
    const [run] = await sql`insert into lexoffice_imports (source, progress, status) values (${source}, '{}', 'fertig') returning id`;
    await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      values (${source}, ${`ar-${source}`}, ${run!.id}, 'downpaymentinvoice', 'einnahme', ${`AR-${source}`}, '2025-03-10', 'open', 'Muster GmbH', 100000, 19000, 119000,
        '[{"rate":1900,"net":100000,"tax":19000}]', '[]', '{"openAmount":119000,"items":[]}', '{}')`;
    const item = (await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === `AR-${source}`);
    expect(item).toMatchObject({ open: 119_000, claim: "receivable", blocker: expect.stringMatching(/^Abschlagsrechnung – /) });
    await expect(legacy.takeOverLegacyItem("test-user", item!.id, "2025-12-31")).rejects.toThrow("Nicht übernehmbar: Abschlagsrechnung");
  });
});
