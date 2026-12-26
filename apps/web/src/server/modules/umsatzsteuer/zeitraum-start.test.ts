import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Erster Buchungsmonat (Postgres)", () => {
  let zeitraum: typeof import("./zeitraum.ts");
  let zahllast: typeof import("./zahllast.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    zeitraum = await import("./zeitraum.ts");
    zahllast = await import("./zahllast.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries cascade`;
  });

  it("ohne Buchung zählt der heutige Monat", async () => {
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2026-11");
  });

  const buchen = (datum: string, herkunft: "invoice" | "eroeffnung" = "invoice") =>
    sql.begin(async (tx) => {
      const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${datum}, 'Test', ${herkunft}, gen_random_uuid(), 'SKR03') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, '1400', 100, 0), (${e!.id}, '8400', 0, 100)`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });

  it("sonst der Monat der frühesten Buchung, auch wenn sie später angelegt wurde", async () => {
    for (const datum of ["2026-09-30", "2026-08-15", "2026-10-02"]) await buchen(datum);
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2026-08");
  });

  it.each(["1999-12-31", "1026-09-15", "2101-02-03"])("eine Buchung vom %s, außerhalb der Zeiträume, ist nicht der Beginn", async (datum) => {
    await buchen(datum);
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2026-11");
    expect(await zeitraum.frequencyOverview(2026, null)).toMatchObject({ taetigkeitAb: null, suggestion: null });
    await buchen("2026-09-30");
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2026-09");
    expect(await zeitraum.frequencyOverview(2026, null)).toMatchObject({ taetigkeitAb: 2026 });
  });

  it("die offene Umsatzsteuer rechnet nur die Zeiträume ab der ersten Buchung darin", async () => {
    await leeren(sql)`truncate vat_returns, vat_frequencies, company cascade`;
    await sql`insert into company (id, name, bundesland) values (1, 'Testfirma', 'BY')`;
    await buchen("2026-09-30");
    await buchen("1026-09-15");
    // Jeder Zeitraum kostet eine Rechnung über das ganze Journal
    const { ohneAbgabe, fruehere } = await zahllast.ladeZahllast("2026-11-16");
    expect(ohneAbgabe).toEqual([
      { year: 2026, month: 9 },
      { year: 2026, month: 10 },
    ]);
    expect(fruehere).toHaveLength(1);
  }, 60_000);

  it("der erste und der letzte Tag der Zeiträume zählen", async () => {
    await buchen("2100-12-31");
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2100-12");
    await buchen("2000-01-01");
    expect(await zeitraum.ersterBuchungsmonat("2026-11-16")).toBe("2000-01");
  });

  it("eine Eröffnung außerhalb zählt nicht, auch nicht als Übernahme eines älteren Betriebs; die nächste dahinter schon", async () => {
    await buchen("1026-01-01", "eroeffnung");
    expect(await buchhaltung.beginnDerBuecher()).toEqual({ date: null, eroeffnung: false });
    await buchen("2026-09-30");
    expect(await buchhaltung.beginnDerBuecher()).toEqual({ date: "2026-09-30", eroeffnung: false });
    await buchen("2026-01-01", "eroeffnung");
    expect(await buchhaltung.beginnDerBuecher()).toEqual({ date: "2026-01-01", eroeffnung: true });
  });
});
