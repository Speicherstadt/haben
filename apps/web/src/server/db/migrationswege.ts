import { isDeepStrictEqual } from "node:util";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type postgres from "postgres";
import { frischeDatenbank } from "./frische-datenbank.ts";
import { bestandJeArt } from "./test-siegel-bestand.ts";
import { readTriggerInventory } from "./trigger-inventory.ts";
import soll from "./trigger-inventory.json";
import { schemaFingerprint } from "../test-db-vorlage.ts";

export async function pruefeProtokoll(sql: postgres.Sql | postgres.TransactionSql, migrationsFolder: string) {
  const ist = await sql`select hash, created_at from drizzle.__drizzle_migrations order by id`;
  const schritte = readMigrationFiles({ migrationsFolder });
  for (const [i, schritt] of schritte.entries()) {
    if (ist[i]?.hash !== schritt.hash || Number(ist[i]?.created_at) !== schritt.folderMillis)
      throw new Error(`drizzle.__drizzle_migrations: Migration ${i.toString().padStart(4, "0")} fehlt oder hat einen anderen Hash oder Zeitstempel`);
  }
  if (ist.length !== schritte.length) throw new Error("drizzle.__drizzle_migrations: zusätzliche Migration");
}

export async function pruefeStand(sql: postgres.Sql, migrationsFolder: string, erwartet: unknown) {
  await pruefeProtokoll(sql, migrationsFolder);
  if (!isDeepStrictEqual(await readTriggerInventory(drizzle(sql)), erwartet))
    throw new Error("trigger-inventory.json: Der Sollbestand stimmt nicht mit der Datenbank überein");
  const [problem] = await sql`select art, tabelle, befund from haben_integrity_problems() limit 1`;
  if (problem) throw new Error(`${problem.art} in ${problem.tabelle}: ${problem.befund}`);
}

const formate = async (sql: postgres.Sql) =>
  (await sql<{ inhalt: string }[]>`select to_jsonb(f)::text as inhalt from seal_formats f order by 1`).map((zeile) => zeile.inhalt);

const siegel = async (sql: postgres.Sql) => [...(await sql`select id, table_name, row_id, format, digest from seals order by id`)];
const kette = async (sql: postgres.Sql) => [...(await sql`select seq, row_hash from audit_log order by seq`)];

// Auch eine neu berechnete, in sich stimmige Kette wäre ein Fehler. Die Vergleichswerte bleiben außerhalb der Datenbank.
export async function nachweis(sql: postgres.Sql, erwartet: string[]) {
  const alt = await siegel(sql);
  const anfang = await kette(sql);
  const vorher = new Set(await formate(sql));
  if (!alt.length || !anfang.length) throw new Error("Testbestand ohne Siegel oder Audit-Kette");
  return async () => {
    if (!isDeepStrictEqual(alt, await siegel(sql))) throw new Error("Siegel beim Update geändert");
    const audit = await kette(sql);
    if (!isDeepStrictEqual(anfang, audit.slice(0, anfang.length))) throw new Error("Bestehende Audit-Kette beim Update geändert");
    // Neue Siegelformate (z. B. 0491) müssen genau die bei einer Neuinstallation hinzugekommenen Definitionen protokollieren.
    if (!isDeepStrictEqual(erwartet, await formate(sql))) throw new Error("Andere Siegelformate nach dem Update als bei Neuinstallation");
    const neu = erwartet.filter((format) => !vorher.has(format));
    const eintraege = await sql<{ inhalt: string }[]>`select new_value::text as inhalt from audit_log
      where seq > ${anfang.at(-1)!.seq} and table_name = 'seal_formats' and action = 'INSERT' order by 1`;
    if (
      audit.length !== anfang.length + neu.length ||
      !isDeepStrictEqual(
        neu,
        eintraege.map((zeile) => zeile.inhalt),
      )
    )
      throw new Error("Neue Audit-Einträge beim Update brauchen einen eigenen Migrationsnachweis");
  };
}

export async function migrationswege(alt: string, aktuell: string, alterSollbestand: unknown) {
  const frisch = await frischeDatenbank(async (sql) => {
    await migrate(drizzle(sql), { migrationsFolder: aktuell });
    await bestandJeArt(sql, "SKR04");
    await pruefeStand(sql, aktuell, soll);
    return { schema: await schemaFingerprint(sql), formate: await formate(sql) };
  });
  await frischeDatenbank(async (sql) => {
    const db = drizzle(sql);
    await migrate(db, { migrationsFolder: alt });
    await bestandJeArt(sql, "SKR03");
    await pruefeStand(sql, alt, alterSollbestand);
    const pruefen = await nachweis(sql, frisch.formate);
    await migrate(db, { migrationsFolder: aktuell });
    await pruefen();
    await pruefeStand(sql, aktuell, soll);
    if (frisch.schema !== (await schemaFingerprint(sql))) throw new Error("Update und Neuinstallation ergeben unterschiedliche Datenbankschemata");
  });
}
