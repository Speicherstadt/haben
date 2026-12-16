import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Einzelunternehmen und Handelsregistereintragung (Postgres, #677)", () => {
  let sql: postgres.Sql;
  let company: typeof import("./company.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  let cash: typeof import("../bank/cash.ts");
  const today = "2026-12-01";
  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("./company.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    cash = await import("../bank/cash.ts");
  }, 60000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate cash_entries, journal_lines, journal_entries, company cascade`;
    await sql`insert into company(id,name,ort,rechtsform) values(1,'Mustermann Werkzeug','Bremen','einzelunternehmen')`;
  });
  it.each(["SKR03", "SKR04"] as const)("%s: Registereintragung erhält die bisherigen Privatbuchungen", async (kontenrahmen) => {
    await sql`update company set kontenrahmen=${kontenrahmen}`;
    await cash.createCashEntry("test:ek", { kind: "einlage", date: "2026-01-03", amount: 5000 }, today);
    const vorher = await sql`select account,debit,credit from journal_lines order by account`;
    const current = company.companySchema.parse(await company.loadCompany());
    await guard.saveCompany(
      "test:ek",
      { ...current, rechtsform: "ek", name: "Mustermann Werkzeug e.K.", registergericht: "Amtsgericht Bremen", registernummer: "HRA 12345" },
      today,
    );
    expect(await company.loadCompany()).toMatchObject({ rechtsform: "ek", name: "Mustermann Werkzeug e.K.", kontenrahmen });
    expect(await sql`select account,debit,credit from journal_lines order by account`).toEqual(vorher);
    await cash.createCashEntry("test:ek", { kind: "entnahme", date: today, amount: 1000 }, today);
    expect(await sql`select sum(debit)::int as debit,sum(credit)::int as credit from journal_lines`).toEqual([{ debit: 6000, credit: 6000 }]);
  });
  it("erlaubt den Statuswechsel auch direkt in SQL, sperrt andere Rechtsträger aber weiterhin", async () => {
    await cash.createCashEntry("test:ek", { kind: "einlage", date: today, amount: 5000 }, today);
    await sql`update company set rechtsform='ek'`;
    for (const ziel of ["gbr", "gmbh", "ug"]) {
      await expect(sql`update company set rechtsform=${ziel}`).rejects.toThrow();
      const current = company.companySchema.parse(await company.loadCompany());
      await expect(guard.saveCompany("test:ek", { ...current, rechtsform: ziel as "gbr" | "gmbh" | "ug" }, today)).rejects.toThrow(/Rechtsform/);
    }
    await sql`update company set rechtsform='einzelunternehmen'`;
    expect((await company.loadCompany()).rechtsform).toBe("einzelunternehmen");
  });
});
