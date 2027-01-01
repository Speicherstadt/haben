import type postgres from "postgres";
import { afterAll, beforeAll, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

let sql: postgres.Sql;
beforeAll(async () => {
  sql = await setupTestDb();
}, 60_000);
afterAll(async () => {
  await sql?.end();
});

// Weg des sevDesk-Umzugs, ohne onlyEmpty (#4517)
it.skipIf(!testDatabaseUrl)("sevDesk: fällt die einzige allgemeine, ungültige Adresse weg, nennt der Hinweis keinen leeren Empfänger", async () => {
  const { addContactWays, contactHistory } = await import("./umzug-kontaktwege.ts");
  const { withActor } = await import("../../db/actor.ts");
  const own = [
    { art: "email", zweck: "allgemein", wert: "kaputt@" },
    { art: "email", zweck: "buchhaltung", wert: "rechnung@amt.example" },
  ];
  const [row] =
    await sql`insert into contacts (name, email, kommunikation) values ('Amt', 'kaputt@, rechnung@amt.example', ${JSON.stringify(own)}::text::jsonb) returning id`;
  const id = row!.id as string;
  const { hint } = await withActor("test-user", async (tx) => addContactWays(tx, id, [], await contactHistory(tx, id)));
  expect(hint).not.toMatch(/gehen an\s+(statt|\.)/);
});
