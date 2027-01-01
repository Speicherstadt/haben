import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../test-db.ts";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: () => ({ handler: (handler: unknown) => handler }),
      handler: (handler: unknown) => handler,
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

describe.skipIf(!testDatabaseUrl)("Seite der Voranmeldung für befreite Kleinunternehmer (#4171, Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  });
  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await sql?.end();
  });

  it("Auswahl und Einstieg nennen Quartale", async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, document_amounts, documents, vat_returns, vat_frequencies, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, kleinunternehmer) values (1, 'Testfirma', 'ist', 'SKR03', true)`;
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    await sql`insert into vat_frequencies (year, from_month, frequency) values (2024, 1, 'keine')`;
    const vat = await import("./vat.ts");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-02T10:00:00Z") });
    expect(await vat.getOpenFilingPeriodKey()).toBe("2026-Q3");
    const { periods } = await vat.getVatPeriod({ data: { year: 2026, month: 43 } } as never);
    expect(periods.slice(0, 3)).toEqual([
      { year: 2026, month: 44 },
      { year: 2026, month: 43 },
      { year: 2026, month: 42 },
    ]);
  }, 30_000);
});
