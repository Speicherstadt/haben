import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withDunningSalutation } from "@haben/core";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../test-db.ts";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/*
 * Migration mahnung_anrede_in_einleitung (#355): Haben setzte die Anrede fest vor die Einleitung jeder Mahnung. Jetzt steht
 * sie darin; die eigenen Standard-Einleitungen der Mahnstufen bekommen sie, andere Bausteine bleiben. Die Texte danach
 * sind dieselben, die withDunningSalutation beim Einlesen einer älteren Exportdatei ergibt.
 */
describe.skipIf(!testDatabaseUrl)("Migration: Anrede der Mahnung in der Einleitung (Postgres, #355)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    const name = decodeURIComponent(new URL(testDatabaseUrl!).pathname.slice(1));
    const admin = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
    await admin`drop database if exists ${admin(name)} with (force)`;
    await admin`create database ${admin(name)}`;
    await admin.end();
    const previous = mkdtempSync(join(tmpdir(), "haben-migrationen-"));
    cpSync(MIGRATIONS, previous, { recursive: true });
    const full = JSON.parse(readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"));
    const idx = full.entries.findIndex((e: { tag: string }) => e.tag.endsWith("_mahnung_anrede_in_einleitung"));
    writeFileSync(join(previous, "meta", "_journal.json"), JSON.stringify({ ...full, entries: full.entries.slice(0, idx) }));
    sql = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder: previous });
  }, 120_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("stellt die Anrede nur den Standard-Einleitungen der Mahnstufen voran, die noch keine haben", async () => {
    // Mit der Anrede (31 Einheiten) genau 2000 UTF-16-Einheiten, und eine zu viel
    const passt = `${"a".repeat(1967)}😀`;
    const zuLang = `${"b".repeat(1968)}😀`;
    const texte: [name: string, kind: string, text: string, standard: string | null][] = [
      ["Erinnerung", "kopf", "unsere Rechnung ist noch offen.", "mahnstufe_1"],
      ["Eigene Anrede", "kopf", "*Guten\u00A0Tag* {ansprechpartner}, bitte zahlen.", "mahnstufe_2"],
      ["Passt genau", "kopf", passt, "mahnstufe_3"],
      ["Schluss", "fuss", "Rufen Sie mich gern an.", "mahnstufe_1"],
      ["Rechnung", "kopf", "Ich berechne Ihnen:", "rechnung"],
      ["Ohne Standard", "kopf", "wir mahnen die Rechnung an.", null],
    ];
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test:vorher', true)`;
      for (const [name, kind, text, standard] of texte)
        await tx`insert into text_blocks (name, kind, text, standard_fuer) values (${name}, ${kind}, ${text}, ${standard})`;
    });

    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS });

    const danach = Object.fromEntries((await sql`select name, text from text_blocks`).map((r) => [r.name, r.text]));
    expect(danach).toEqual({
      Erinnerung: "Sehr geehrte Damen und Herren,\nunsere Rechnung ist noch offen.",
      "Eigene Anrede": "*Guten\u00A0Tag* {ansprechpartner}, bitte zahlen.",
      "Passt genau": `Sehr geehrte Damen und Herren,\n${passt}`,
      Schluss: "Rufen Sie mich gern an.",
      Rechnung: "Ich berechne Ihnen:",
      "Ohne Standard": "wir mahnen die Rechnung an.",
    });
    for (const name of ["Erinnerung", "Eigene Anrede", "Passt genau"]) expect(danach[name]).toBe(withDunningSalutation(texte.find(([n]) => n === name)![2]));
    expect(withDunningSalutation(zuLang)).toBe(zuLang);
    const urheber = await sql`select distinct actor from audit_log where table_name = 'text_blocks' and actor <> 'test:vorher'`;
    expect(urheber).toEqual([{ actor: "system:migration" }]);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  }, 120_000);
});
