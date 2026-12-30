import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Der Assistent nennt die Fälligkeit je Zeitraum, wenn die Dauerfristverlängerung erst im Lauf des Jahres beginnt (#2788) */
describe.skipIf(!testDatabaseUrl)("MCP: Dauerfristverlängerung ab Juni 2026 (Postgres)", () => {
  let tools: typeof import("./tools.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    tools = await import("./tools.ts");
    await leeren(sql)`truncate vat_extensions, vat_frequencies, vat_returns, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY')`;
    await sql`insert into vat_extensions (year, active, sondervorauszahlung, from_month) values (2026, true, 240000, 6)`;
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const run = (name: string, args = {}) => tools.MCP_TOOLS.find((t) => t.name === name)!.run(args, { ...tools.todayContext(), today: "2026-06-05" });

  for (const name of ["ustva_ausfuellliste", "umsatzsteuer_voranmeldung"]) {
    it(`${name}: Mai am 10.06., Juni am 10.08.2026`, async () => {
      expect(await run(name, { zeitraum: "2026-05" })).toMatchObject({ faellig: "2026-06-10" });
      expect(await run(name, { zeitraum: "2026-06" })).toMatchObject({ faellig: "2026-08-10" });
    });
  }

  it("uebersicht am 05.06.2026: Voranmeldung für Mai am 10.06.", async () => {
    expect(JSON.stringify(await run("uebersicht"))).toContain('"faellig":"2026-06-10"');
  });
});
