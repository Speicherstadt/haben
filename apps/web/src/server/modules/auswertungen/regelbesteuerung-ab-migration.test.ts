import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import * as schema from "../../db/schema.ts";

const migrationsFolder = fileURLToPath(new URL("../../../../drizzle", import.meta.url));

describe.skipIf(!testDatabaseUrl)("Regelbesteuerung ab aus dem bisherigen Protokoll (Postgres, #2843)", () => {
  let sql: postgres.Sql;
  let previous: string;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const vj = year - 1;
  const januar = `${year}-01-01`;

  beforeAll(async () => {
    const initial = await setupTestDb();
    await initial.end();
    previous = mkdtempSync(join(tmpdir(), "haben-kleinunternehmer-"));
    cpSync(migrationsFolder, previous, { recursive: true });
    const journal = join(previous, "meta", "_journal.json");
    const full = JSON.parse(readFileSync(journal, "utf8"));
    const idx = full.entries.findIndex((e: { tag: string }) => e.tag.endsWith("_kleinunternehmer_changes"));
    expect(idx).toBeGreaterThan(0);
    writeFileSync(journal, JSON.stringify({ ...full, entries: full.entries.slice(0, idx) }));
  }, 30_000);
  beforeEach(async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await admin`drop database if exists ${admin(name)} with (force)`;
      await admin`create database ${admin(name)}`;
    } finally {
      await admin.end();
    }
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder: previous });
  }, 90_000);
  afterEach(async () => {
    await sql?.end();
  });

  async function update() {
    const db = drizzle(sql, { schema });
    const vorher = await sql`select seq, row_hash from audit_log order by seq`;
    await migrate(db, { migrationsFolder });
    await migrate(db, { migrationsFolder });
    expect(await sql`select seq, row_hash from audit_log where seq <= ${vorher.at(-1)!.seq} order by seq`).toEqual(vorher);
    expect(await sql`select * from haben_integrity_problems()`).toEqual([]);
    return db;
  }

  it("übernimmt Wechsel und berichtigte Tage einmalig in der Kettenfolge", async () => {
    await sql`insert into company (id) values (1)`;
    await sql`update company set name = 'Test'`;
    await sql`update company set kleinunternehmer = true`;
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = '2024-06-01'`;
    await sql`update company set regelbesteuerung_ab = '2024-01-01'`;
    const db = await update();
    const { kleinunternehmerStand } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect((await kleinunternehmerStand(db)).aenderungen).toEqual([
      { date: today, value: true },
      { date: "2024-06-01", value: false, ab: true },
      { date: "2024-01-01", value: false, ab: true },
    ]);
  });

  it("übernimmt eine vor der Einrichtung benutzte Vorgabe", async () => {
    await sql`insert into company (id) values (1)`;
    await sql`insert into vat_returns (year, month, status) values (${vj}, 6, 'sent')`;
    await sql`update company set kleinunternehmer = true`;
    const db = await update();
    const { kleinunternehmerForMonth } = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    expect(await kleinunternehmerForMonth(vj, 6, db)).toBe(false);
    expect(await kleinunternehmerForMonth(year, 12, db)).toBe(true);
  });

  const ohneApp = (set: string) => sql.unsafe(`update company set ${set} where id = 1`);

  /** Ein Eintrag wie vor firmendaten_gespeichert_at (Migration 0115 ff.), angehängt an die Kette */
  async function alterEintrag(akteur: string, aktion: string, alt: object | null, neu: object) {
    await sql`insert into audit_log (actor, table_name, row_id, action, old_value, new_value)
      values (${akteur}, 'company', '1', ${aktion}, ${alt === null ? null : JSON.stringify(alt)}::jsonb, ${JSON.stringify(neu)}::jsonb)`;
  }

  it.skipIf(today === januar)("alte unbestätigte Erstanlage ohne firmendaten_gespeichert_at zählt nicht (Gegenprobe system:setup)", async () => {
    await alterEintrag("system:setup", "INSERT", null, { id: 1, name: "", kleinunternehmer: false });
    const db = await update();
    const company = await import("../stammdaten/company.ts");
    const verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    await company.loadCompany(db);
    await ohneApp("name = 'Musterbetrieb Test'");
    await ohneApp("kleinunternehmer = true");
    expect(await verlauf.kleinunternehmerForMonth(vj, 12, db)).toBe(true);
    await ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`);
    expect(await verlauf.kleinunternehmerForMonth(year, 1, db)).toBe(false);
  });

  it.skipIf(today === januar)("alte bestätigte Regelbesteuerung ohne firmendaten_gespeichert_at zählt (Gegenprobe NOT neu ? …)", async () => {
    await alterEintrag("system:setup", "INSERT", null, { id: 1, name: "", kleinunternehmer: false });
    await alterEintrag("altbestand:inhaber", "UPDATE", { id: 1, name: "", kleinunternehmer: false }, { id: 1, name: "Altbetrieb", kleinunternehmer: false });
    const db = await update();
    const company = await import("../stammdaten/company.ts");
    const verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    await company.loadCompany(db);
    await ohneApp("name = 'Musterbetrieb Test'");
    await ohneApp("kleinunternehmer = true");
    expect(await verlauf.kleinunternehmerForMonth(vj, 12, db)).toBe(false);
    await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("nach dem letzten Wechsel zum Kleinunternehmer");
  });
});
