import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Jahresgrenze der Datenbank bei einer Firma mit Kalenderjahr (Refs #701). Diese vier Funktionen bauen das Kalenderjahr fest ein:
 * die Sperre abgeschlossener Jahre und ihr Prüfwert (haben_check_year_open, haben_year_digest, 0098), die Sperre für den
 * Abgang gebuchter Anlagen (haben_reject_booked_asset, 0407) und das Siegel der AfA (haben_seal_digest, 0353). Die Tests
 * halten fest, was am 31.12. und am 01.01. gilt, damit eine spätere Fassung mit Wirtschaftsjahr bei Kalenderjahr genau
 * dasselbe tut: dieselbe Sperre, derselbe Prüfwert für abgeschlossene Jahre, dieselben Siegel.
 */
describe.skipIf(!testDatabaseUrl)("Jahresgrenze bei Kalenderjahr (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const KONTEN = {
    SKR03: { bank: "1200", erloes: "8400", afa: "4830", edv: "0650" },
    SKR04: { bank: "1800", erloes: "4400", afa: "6220", edv: "0670" },
  } as const;
  type Kontenrahmen = keyof typeof KONTEN;

  type Rechtsform = "gmbh" | "einzelunternehmen";

  async function firma(kontenrahmen: Kontenrahmen, versteuerung: "ist" | "soll", rechtsform: Rechtsform = "gmbh") {
    // year_closings ist nur anhängbar; leeren geht an den Triggern vorbei
    await leeren(sql)`truncate journal_lines, journal_entries, asset_depreciations, assets, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform})`;
  }

  /** Festgeschriebene Buchung an einem Tag, wie sie Haben anlegt: Kopf und Zeilen in einer Transaktion */
  async function buchung(kontenrahmen: Kontenrahmen, date: string, id: string = crypto.randomUUID()) {
    const k = KONTEN[kontenrahmen];
    const betrag = 11900;
    return sql.begin(async (tx) => {
      const [e] = await tx`insert into journal_entries (id, date, description, source_type, source_id, kontenrahmen)
        values (${id}, ${date}, ${`Erlös ${date}`}, 'document', gen_random_uuid(), ${kontenrahmen}) returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit)
        values (${e!.id}, ${k.bank}, ${betrag}, 0), (${e!.id}, ${k.erloes}, 0, ${betrag})`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
      return e!.id as string;
    });
  }

  const abschliessen = (year: number) => sql`insert into year_closings (year) values (${year})`;

  const abschluss = async (year: number) =>
    (await sql<{ entries: number; digest: string }[]>`select entries, digest from year_closings where year = ${year}`)[0]!;

  const jetzt = async (year: number) =>
    (await sql<{ entries: number; digest: string }[]>`select entries, digest from haben_year_digest(${year})`)[0]!;

  /*
   * Der Prüfwert so, wie ihn 0098 rechnet, eingefroren als Vergleich: Buchungen vom 01.01. bis 31.12., je ID und Siegelinhalt,
   * in der Reihenfolge Datum, ID. Die Funktion liegt in pg_temp der Verbindung. Sie ruft das heutige haben_seal_digest auf;
   * dass gespeicherte Prüfwerte nach einer neuen Fassung weiter passen, prüft erst ein Migrationstest (wie
   * migrate-siegel-angebote-anlagen.test.ts) mit der Migration selbst.
   */
  async function pruefwert0098(year: number) {
    return sql.begin(async (tx) => {
      await tx.unsafe(`CREATE OR REPLACE FUNCTION pg_temp.year_digest_0098(y integer, OUT entries integer, OUT digest text)
        LANGUAGE sql STABLE AS $$
          SELECT count(*)::integer,
                 encode(sha256(convert_to(coalesce(string_agg(
                   e.id::text || ':' || haben_seal_digest('journal_entries', e.id, coalesce(s.columns, haben_seal_columns('journal_entries'))),
                   ',' ORDER BY e.date, e.id), ''), 'UTF8')), 'hex')
            FROM journal_entries e
            LEFT JOIN seals s ON s.table_name = 'journal_entries' AND s.row_id = e.id
           WHERE e.date >= make_date(y, 1, 1) AND e.date < make_date(y + 1, 1, 1)
        $$`);
      const [row] = await tx<{ entries: number; digest: string }[]>`select entries, digest from pg_temp.year_digest_0098(${year})`;
      return row!;
    });
  }

  describe.each([
    ["SKR03", "ist", "gmbh", 1],
    ["SKR04", "soll", "gmbh", 2],
    ["SKR03", "soll", "einzelunternehmen", 3],
  ] as const)("%s, %s, %s", (kontenrahmen, versteuerung, rechtsform, fall) => {
    it("schließt mit 2026 genau die Buchungen vom 01.01. bis 31.12.2026 ein, mit dem Prüfwert aus 0098", async () => {
      await firma(kontenrahmen, versteuerung, rechtsform);
      // Zwei Buchungen am selben Tag, die ID mit „f“ zuerst angelegt: Die Reihenfolge Datum, ID ist so sicher geprüft.
      // Je Fall eigene IDs, weil leeren die Siegel der Fälle davor stehen lässt
      await buchung(kontenrahmen, "2026-06-15", `ffffffff-0000-4000-8000-00000000000${fall}`);
      await buchung(kontenrahmen, "2026-06-15", `00000000-0000-4000-8000-00000000000${fall}`);
      for (const date of ["2025-12-31", "2026-01-01", "2026-12-31", "2027-01-01"]) await buchung(kontenrahmen, date);
      const vorher = await pruefwert0098(2026);
      await abschliessen(2026);
      expect(vorher.entries).toBe(4);
      expect(await abschluss(2026)).toEqual(vorher);
      expect(await jetzt(2026)).toEqual(vorher);
    });

    it("sperrt nach dem Abschluss 2026 den 01.01. und den 31.12.2026, nicht den 31.12.2025 und nicht den 01.01.2027", async () => {
      await firma(kontenrahmen, versteuerung, rechtsform);
      await buchung(kontenrahmen, "2026-03-01");
      await abschliessen(2026);
      for (const date of ["2026-01-01", "2026-12-31"]) {
        await expect(buchung(kontenrahmen, date)).rejects.toThrow("Das Jahr 2026 ist abgeschlossen");
      }
      for (const date of ["2025-12-31", "2027-01-01"]) await buchung(kontenrahmen, date);
      expect(await jetzt(2026)).toEqual(await abschluss(2026));
    });
  });

  describe("Anlagen mit gebuchter AfA 2026", () => {
    /*
     * Befunde zu genau dieser Anlage und ihrer AfA. firma() leert die Tabellen an den Triggern vorbei; Siegel und
     * Audit-Log der Fälle davor melden sich deshalb auch, gehören aber nicht zu dem, was hier geprüft wird.
     */
    const problems = async (ids: string[], tx: postgres.Sql | postgres.TransactionSql = sql) =>
      (
        await tx<{ tabelle: string; zeile: string | null; befund: string }[]>`select tabelle, zeile, befund from haben_integrity_problems()`
      ).filter((p) => p.zeile !== null && ids.includes(p.zeile));

    async function gebuchteAnlage(abgang: string | null = null) {
      await firma("SKR03", "ist");
      const [a] = await sql`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months, disposal_date)
        values ('Laptop', 'edv', 'linear', '0650', '2026-01-05', 150000, 36, ${abgang}) returning id`;
      const entry = await sql.begin(async (tx) => {
        const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
          values ('2026-12-31', 'AfA', 'asset', ${a!.id}, 'SKR03') returning id`;
        await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, '4830', 50000, 0), (${e!.id}, '0650', 0, 50000)`;
        await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
        return e!.id as string;
      });
      const [afa] = await sql`insert into asset_depreciations (asset_id, year, depreciation, entry_id)
        values (${a!.id}, 2026, 50000, ${entry}) returning id`;
      return { id: a!.id as string, afa: afa!.id as string };
    }

    it("lehnt den Abgang am 31.12.2026 ab und lässt den 01.01.2027 zu", async () => {
      const { id, afa } = await gebuchteAnlage();
      await expect(sql`update assets set disposal_date = '2026-12-31' where id = ${id}`).rejects.toThrow("Der Abgang geht nur in ein Jahr nach 2026");
      await sql`update assets set disposal_date = '2027-01-01' where id = ${id}`;
      expect(await problems([id, afa])).toEqual([]);
    });

    it("hält einen Abgang am 31.12.2026 fest und lässt einen am 01.01.2027 verschieben", async () => {
      const fest = await gebuchteAnlage("2026-12-31");
      for (const neu of ["2027-01-01", null]) {
        await expect(sql`update assets set disposal_date = ${neu} where id = ${fest.id}`).rejects.toThrow("Der Abgang geht nur in ein Jahr nach 2026");
      }
      const offen = await gebuchteAnlage("2027-01-01");
      await sql`update assets set disposal_date = '2027-06-30' where id = ${offen.id}`;
      expect(await problems([offen.id, offen.afa])).toEqual([]);
    });

    it("nimmt einen Abgang am 31.12.2026 ins Siegel der AfA 2026 auf, einen am 01.01.2027 nicht", async () => {
      const { id, afa } = await gebuchteAnlage();
      const nachAenderung = (date: string) =>
        sql
          .begin(async (tx) => {
            // Wie ein Betreiber mit vollem Zugriff: Trigger abgeschaltet, danach zurückgerollt
            await tx`set local session_replication_role = replica`;
            await tx`update assets set disposal_date = ${date} where id = ${id}`;
            await tx`set local session_replication_role = origin`;
            const found = await problems([id, afa], tx);
            throw Object.assign(new Error("rollback"), { found });
          })
          .catch((error: Error & { found?: unknown }) => {
            if (!error.found) throw error;
            return error.found;
          });
      expect(await nachAenderung("2027-01-01")).toEqual([]);
      expect(await nachAenderung("2026-12-31")).toEqual([{ tabelle: "asset_depreciations", zeile: afa, befund: "Inhalt passt nicht zum Siegel" }]);
    });
  });
});
