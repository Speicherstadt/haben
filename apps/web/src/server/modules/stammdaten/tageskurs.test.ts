import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Tageskurs statt der USt-Umrechnungskurse des BMF (§ 16 Abs. 6 UStG): steuerlich relevant, gilt nur mit Gestattung des
 * Finanzamts. Er steht unter Einstellungen › Fremdwährung (#2459), nicht mehr in den Firmendaten; deren Speichern darf
 * ihn deshalb weder ein- noch ausschalten. Daten erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Tageskurs speichern (Postgres, #2459)", () => {
  let sql: postgres.Sql;
  let company: typeof import("./company.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  const today = "2026-12-04";

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("./company.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    await sql`insert into company(id, strasse, plz, ort) values (1, 'Lindenstraße 12', '10969', 'Berlin') on conflict (id) do nothing`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const gespeichert = async () => (await sql`select tageskurs from company`)[0]?.tageskurs;
  /** Was das Formular der Firmendaten schickt: alle Felder der Firma, aber keinen Tageskurs */
  const firmendatenSpeichern = async () => {
    const { tageskurs: _t, ...ohne } = await company.loadCompany();
    await guard.saveCompany("test-user", company.companySchema.parse(ohne), today);
  };

  it("lässt den Tageskurs beim Speichern der Firmendaten ohne dieses Feld, wie er war", async () => {
    await sql`update company set tageskurs = true`;
    await firmendatenSpeichern();
    expect(await gespeichert()).toBe(true);
    await sql`update company set tageskurs = false`;
    await firmendatenSpeichern();
    expect(await gespeichert()).toBe(false);
  });

  it("schaltet den Tageskurs mit setTageskurs ein und aus und protokolliert es im Änderungsprotokoll", async () => {
    await company.setTageskurs("test-user", true);
    expect(await gespeichert()).toBe(true);
    await company.setTageskurs("test-user", false);
    expect(await gespeichert()).toBe(false);
    const protokoll = await sql`
      select new_value->>'tageskurs' as tageskurs, actor from audit_log
      where table_name = 'company' and action = 'UPDATE' and new_value->>'tageskurs' is distinct from old_value->>'tageskurs'
      order by seq desc limit 2`;
    expect(protokoll.map((zeile) => [zeile.tageskurs, zeile.actor])).toEqual([
      ["false", "test-user"],
      ["true", "test-user"],
    ]);
  });
});
