import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { wechseltageSetzen } from "../../db/test-protokoll.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("TDD: Kfz-Privatnutzung bei Ausstieg aus § 19 im laufenden Jahr (Postgres)", () => {
  let assets: typeof import("./assets.ts");
  let auswertung: typeof import("./assets-auswertung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("./assets.ts");
    auswertung = await import("./assets-auswertung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate asset_depreciations, assets, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_amounts, documents, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, kleinunternehmer) values (1, 'Testfirma', 'ist', 'SKR03', 'BY', true)`;
  });

  it("Umsatzsteuer der Privatnutzung im Jahr (EÜR) = Summe der Monate der Voranmeldung", async () => {
    const year = 2026;
    await sql`update company set kleinunternehmer = false`;
    // Kleinunternehmer seit 2024, am 15. September ausgeschaltet: Januar bis August § 19, Rest regulär
    const [an, aus] = await sql<{ id: number }[]>`select id::int from kleinunternehmer_changes order by id`;
    await wechseltageSetzen(sql, { [an!.id]: "2024-01-01", [aus!.id]: "2026-09-15" });
    await assets.createAsset(actor, {
      name: "VW Passat",
      kind: "kfz",
      method: "linear",
      acquisitionDate: `${year - 2}-01-10`,
      cost: 3_600_000,
      usefulLifeMonths: 72,
      openingDate: `${year - 1}-01-01`,
      openingBookValue: 3_000_000,
      disposalDate: null,
      note: "",
      privateUse: { listPrice: 4_000_000, drive: "verbrenner", rate: 100, vat: true },
    });

    const monthly: number[] = [];
    for (let m = 1; m <= 12; m++) monthly.push((await auswertung.privateUseForMonth(year, m)).reduce((s, r) => s + r.tax, 0));
    expect(monthly.map((tax) => tax > 0)).toEqual([...Array<boolean>(8).fill(false), ...Array<boolean>(4).fill(true)]);
    expect((await auswertung.withdrawalsForEuer(year)).ustEntnahmen).toBe(monthly.reduce((s, tax) => s + tax, 0));
  }, 60_000);
});
