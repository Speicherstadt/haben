import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rolledBack, tamper } from "../modules/auswertungen/test-anhaengbar.ts";
import { testDatabaseUrl } from "../test-db.ts";
import { migrieren, migrationsDb } from "./test-migrationen.ts";

describe.skipIf(!testDatabaseUrl)("Jahresabschluss vor der Umstellung auf Buchungsdokumente (#3097, Postgres)", () => {
  let sql: postgres.Sql;
  let vorher: { year: number; entries: number; digest: string; closed_at: Date }[];

  async function buchen(datum: string) {
    await sql.begin(async (tx) => {
      const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${datum}, 'Büro', 'manuell', gen_random_uuid(), 'SKR04') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, '6300', 100, 0), (${e!.id}, '1800', 0, 100)`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });
  }

  beforeAll(async () => {
    sql = await migrationsDb();
    await migrieren(sql, "0479_siegel_dokumente_tabellen");
    await sql`insert into company (id, name, kontenrahmen, rechtsform) values (1, 'Test GmbH', 'SKR04', 'gmbh')`;
    await buchen("2022-01-01");
    await buchen("2024-01-01");
    await buchen("2025-01-01");
    await buchen("2026-01-01");
    await sql`insert into year_closings (year) values (2022), (2023), (2024), (2025)`;
    // Trotz intakter Siegel stimmt 2022 nur die Anzahl nicht, 2024 nur der Prüfwert.
    await sql.begin((tx) => tamper(tx, () => tx`update year_closings set entries = 7 where year = 2022`));
    await sql.begin((tx) => tamper(tx, () => tx`update year_closings set digest = repeat('0', 64) where year = 2024`));
    await migrieren(sql, "0487_jahresabschluss_dokumente");
    // 2026 enthält Buchungen beider Siegelformate, wurde aber noch über Spalten abgeschlossen.
    await buchen("2026-12-31");
    await sql`insert into year_closings (year) values (2026)`;
    vorher = await sql<typeof vorher>`select * from year_closings order by year`;
    await migrieren(sql);
    await migrieren(sql);
  }, 120_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("bestätigt den Bestand einmal in der Kette und nur bei richtiger Anzahl und richtigem Prüfwert", async () => {
    expect(await sql`select * from year_closings order by year`).toEqual(vorher);
    const hinweise = await sql`select row_id, (new_value ->> 'entries')::int as anzahl, new_value ->> 'digest' as alt, new_value ->> 'document_digest' as neu
      from audit_log where table_name = 'year_closing_digests' and actor = 'system:migration' order by seq`;
    expect(hinweise).toEqual(
      vorher.map((c) => ({
        row_id: String(c.year),
        anzahl: c.entries,
        alt: c.digest,
        neu: c.year === 2022 || c.year === 2024 ? null : expect.stringMatching(/^v1:[a-f0-9]{64}$/),
      })),
    );
    expect(await sql`select * from haben_integrity_problems() where art = 'kette'`).toEqual([]);
  });

  it("akzeptiert keine nachträgliche Bestätigung für den schon beschädigten Abschluss", async () => {
    await rolledBack(sql, async (tx) => {
      await tx`insert into audit_log (actor, table_name, row_id, action, new_value)
        select 'system:migration', 'year_closing_digests', '2024', 'INSERT', jsonb_build_object('digest', c.digest, 'document_digest', d.digest)
          from year_closings c cross join lateral haben_year_document_digest(c.year) d where c.year = 2024`;
      expect(await tx`select digest from haben_year_digest(2024)`).toEqual([{ digest: null }]);
    });
  });

  it("prüft alte Abschlüsse auch nach dem Umbenennen und erkennt eine spätere Änderung", async () => {
    await rolledBack(sql, async (tx) => {
      await tx`alter table journal_entries rename column date to datum`;
      await tx`alter table journal_lines rename column account to konto`;
      const status = () => tx`select c.year, d.entries, coalesce(c.digest = d.digest, false) as intact
        from year_closings c cross join lateral haben_year_digest(c.year) d order by c.year`;
      expect(await status()).toEqual([
        { year: 2022, entries: 1, intact: false },
        { year: 2023, entries: 0, intact: true },
        { year: 2024, entries: 1, intact: false },
        { year: 2025, entries: 1, intact: true },
        { year: 2026, entries: 2, intact: true },
      ]);
      await tamper(
        tx,
        () => tx`update journal_lines set konto = '6815' where konto = '6300'
        and entry_id = (select id from journal_entries where datum = '2025-01-01')`,
      );
      expect((await status()).filter((c) => !c.intact).map((c) => c.year)).toEqual([2022, 2024, 2025]);
    });
  });

  it.each(["2026-01-01", "2026-12-31"])("erkennt an der Buchung vom %s einen Nachtrag in einer später eingeführten Spalte", async (datum) => {
    await rolledBack(sql, async (tx) => {
      await tx`select haben_migration_begin()`;
      await tx`alter table journal_lines add column vermerk text`;
      const [neu] = await tx<{ q: string }[]>`select haben_seal_builder_sql('haben_doc_journal_entries_2',
        '{"tabelle":"journal_entries", "teile":[{"tabelle":"journal_lines","fk":"entry_id","reihenfolge":["id"]}]}') as q`;
      await tx.unsafe(neu!.q);
      await tx`select haben_seal_format('journal_entries', 'haben_doc_journal_entries_2')`;
      await tx`select haben_migration_check()`;
      const intakt = () => tx`select c.year from year_closings c cross join lateral haben_year_digest(c.year) d
        where c.entries = d.entries and c.digest = d.digest order by c.year`;
      expect(await intakt()).toEqual([{ year: 2023 }, { year: 2025 }, { year: 2026 }]);
      await tamper(
        tx,
        () => tx`update journal_lines set vermerk = 'Nachtrag'
        where entry_id = (select id from journal_entries where date = ${datum}) and account = '6300'`,
      );
      expect(await intakt()).toEqual([{ year: 2023 }, { year: 2025 }]);
    });
  });
});
