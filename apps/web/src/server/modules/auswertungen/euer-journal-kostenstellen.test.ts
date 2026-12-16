import { eq } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Kostenstellen-Storno und Kontenrahmen (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it.each([
    { konto: "4530", erwartet: "SKR03" },
    { konto: "6530", erwartet: "SKR04" },
  ])("wertet Gegenbuchungen auf $konto in $erwartet aus", async ({ konto, erwartet }) => {
    const { db, schema } = await import("../../db/index.ts");
    const { buchungen } = await import("./euer-journal-buchungen.ts");
    const storno = await sql.begin(async (tx) => {
      const [original] = await tx`insert into journal_entries (date,description,source_type,source_id,kontenrahmen)
        values ('2025-12-19','Beleg','document',gen_random_uuid(),'SKR03') returning id, source_id`;
      await tx`insert into journal_lines (entry_id,account,debit,credit,kost1,euer_gruppierung)
        values (${original!.id},'4530',6000,0,'KFZ_A',1),(${original!.id},'4530',4000,0,'KFZ_B',1),
               (${original!.id},'1576',1900,0,null,null),(${original!.id},'1600',0,11900,null,null)`;
      await tx`update journal_entries set locked_at=now() where id=${original!.id}`;
      const [gegenbuchung] = await tx`insert into journal_entries (date,description,source_type,source_id,kontenrahmen,reverses_id)
        values ('2026-01-03','Storno Beleg','document',${original!.source_id},'SKR04',${original!.id}) returning id`;
      await tx`insert into journal_lines (entry_id,account,debit,credit,kost1,euer_gruppierung)
        select ${gegenbuchung!.id}, case when account='4530' then ${konto} else account end, credit,debit,kost1,euer_gruppierung
        from journal_lines where entry_id=${original!.id}`;
      await tx`update journal_entries set locked_at=now() where id=${gegenbuchung!.id}`;
      return gegenbuchung!.id as string;
    });

    const [buchung] = await buchungen(db, eq(schema.journalEntries.id, storno));
    expect(buchung?.zeilen).toContainEqual({ account: konto, debit: 0, credit: 10000, taxCode: null });
    expect(buchung?.kontenrahmen).toBe(erwartet);
  });
});
