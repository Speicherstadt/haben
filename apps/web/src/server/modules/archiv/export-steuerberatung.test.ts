import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Was das Jahresarchiv der Steuerberatung weglässt, das des Inhabers aber nennt
describe.skipIf(!testDatabaseUrl)("Jahresarchiv für die Steuerberatung (Postgres)", () => {
  let sql: postgres.Sql;
  const archive: Partial<Record<"inhaber" | "steuerberatung", Record<string, string>>> = {};
  const DIGEST = { invoices: "ab".repeat(32), trips: "cd".repeat(32) };

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user" (id, name, email, role, created_at) values
      ('inhaber-1', 'Max Mustermann', 'max@example.com', 'inhaber', '2026-01-05T09:00:00Z')`;
    await sql`insert into user_logins (user_id, role, method) values ('inhaber-1', 'inhaber', 'passkey')`;
    await sql`insert into company (id, name, mcp_enabled) values (1, 'Mustermann IT', true)
      on conflict (id) do update set name = excluded.name, mcp_enabled = true`;
    await sql`insert into mcp_tokens (name, token_hash, prefix, scopes, expires_at) values
      ('Claude am Laptop', 'h-1', 'hb_1', ${["haben:lesen"]}, '2099-01-01T00:00:00Z'),
      ('Shop', 'h-2', 'hb_2', ${["haben:lesen"]}, '2099-01-01T00:00:00Z')`;
    await sql`insert into inbox_settings (host, port, secure, username, folder, outbound_folder, ciphertext)
      values ('imap.example.com', 993, true, 'belege@example.com', 'Eingangsordner', 'Ausgangsordner', ${Buffer.from("x")})`;
    for (const [tabelle, digest] of Object.entries(DIGEST)) {
      await sql`insert into seals (table_name, row_id, format, digest) values (${tabelle}, gen_random_uuid(), 1, ${digest})`;
    }
    const { exportYear } = await import("./export.ts");
    for (const leser of ["inhaber", "steuerberatung"] as const) {
      const teile: Uint8Array[] = [];
      for await (const teil of exportYear(new Date().getFullYear(), new Date(), [], leser)) teile.push(teil);
      const dateien = unzipSync(Buffer.concat(teile));
      archive[leser] = Object.fromEntries(Object.entries(dateien).map(([pfad, inhalt]) => [pfad, new TextDecoder().decode(inhalt)]));
    }
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("nennt den Digest eines Siegels nur zu Tabellen, deren Werte für sie bestimmt sind", () => {
    const voll = archive.inhaber!["protokoll/audit.csv"]!;
    const kanzlei = archive.steuerberatung!["protokoll/audit.csv"]!;
    expect(voll).toContain(DIGEST.invoices);
    expect(voll).toContain(DIGEST.trips);
    expect(kanzlei).toContain(DIGEST.invoices);
    expect(kanzlei).not.toContain(DIGEST.trips);
  });

  it("nennt in der Verfahrensdokumentation keine Zugangsangaben", () => {
    const voll = archive.inhaber!["verfahrensdokumentation.md"]!;
    const kanzlei = archive.steuerberatung!["verfahrensdokumentation.md"]!;
    const angaben = ["imap.example.com", "belege@example.com", "Eingangsordner", "Ausgangsordner", "max@example.com", "zuletzt angemeldet", "Claude am Laptop"];
    for (const angabe of angaben) {
      expect(voll, angabe).toContain(angabe);
      expect(kanzlei, angabe).not.toContain(angabe);
    }
    expect(kanzlei).toContain("Ein Postfach für Belege ist eingerichtet.");
    expect(kanzlei).toContain("Max Mustermann: Inhaber");
    expect(kanzlei).toContain("API-Tokens: 2");
  });
});
