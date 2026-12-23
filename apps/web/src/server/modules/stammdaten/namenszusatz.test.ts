import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Namenszusatz in den Firmendaten (#1361), etwa „Inh. Max Mustermann“ unter einem Fantasienamen. Daten erfunden. */
describe.skipIf(!testDatabaseUrl)("Namenszusatz speichern (Postgres, #1361)", () => {
  let sql: postgres.Sql;
  let company: typeof import("./company.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  const today = "2026-12-23";

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("./company.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    await sql`insert into company(id, name) values (1, 'Lindenwerk Design') on conflict (id) do update set name = excluded.name`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const gespeichert = () => sql`select name, name_zusatz from company`;
  const mit = async (werte: Record<string, unknown>) => company.companySchema.safeParse({ ...(await company.loadCompany()), ...werte });

  it("ist leer, bis jemand ihn einträgt", async () => {
    expect(await gespeichert()).toEqual([{ name: "Lindenwerk Design", name_zusatz: "" }]);
  });

  it("speichert ihn ohne Leerzeichen am Rand neben dem Namen und leert ihn wieder", async () => {
    await guard.saveCompany("test-user", (await mit({ nameZusatz: "  Inh. Max Mustermann " })).data!, today);
    expect(await gespeichert()).toEqual([{ name: "Lindenwerk Design", name_zusatz: "Inh. Max Mustermann" }]);
    await guard.saveCompany("test-user", (await mit({ nameZusatz: "" })).data!, today);
    expect(await gespeichert()).toEqual([{ name: "Lindenwerk Design", name_zusatz: "" }]);
  });

  it("lässt ihn unverändert, wenn das Feld beim Speichern fehlt", async () => {
    await guard.saveCompany("test-user", (await mit({ nameZusatz: "Inh. Max Mustermann" })).data!, today);
    await guard.saveCompany("test-user", (await mit({ nameZusatz: undefined })).data!, today);
    expect(await gespeichert()).toEqual([{ name: "Lindenwerk Design", name_zusatz: "Inh. Max Mustermann" }]);
  });

  it("nimmt höchstens 100 Zeichen in einer Zeile an", async () => {
    expect((await mit({ nameZusatz: "x".repeat(100) })).success).toBe(true);
    expect((await mit({ nameZusatz: "x".repeat(101) })).success).toBe(false);
  });
});
