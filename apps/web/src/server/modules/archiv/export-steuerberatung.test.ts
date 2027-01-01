import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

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
    await sql`insert into archive_target (url, file_field, header_name, ciphertext, since)
      values ('https://dokumente.example.com/api', 'datei', 'Authorization', ${Buffer.from("x")}, '2026-11-02T09:00:00Z')`;
    await sql`insert into mail_settings (host, port, secure, username, ciphertext, from_address, reminder_to)
      values ('smtp.example.org', 465, true, 'x', ${Buffer.from("x")}, 'ich@example.org', 'pruefwert@example.com')`;
    const ziel = "rest:https://sicherung.example.com/haben";
    await sql`insert into backup_status (kind, ok, message, target, at) values
      ('backup', true, '', ${ziel}, now() - interval '2 hours'),
      ('restore_check', true, 'geprüft aus sftp:pruefung.example.com:/restic', null, now() - interval '3 hours'),
      ('restore_check', false, 'unable to open repository at rest:https://fehler.example.com', null, now() - interval '1 hour')`;
    for (const [tabelle, digest] of Object.entries(DIGEST)) {
      await sql`insert into seals (table_name, row_id, format, digest) values (${tabelle}, gen_random_uuid(), 1, ${digest})`;
    }
    const { exportYear } = await import("./export.ts");
    for (const leser of ["inhaber", "steuerberatung"] as const) {
      const teile: Uint8Array[] = [];
      for await (const teil of exportYear(Number(today().slice(0, 4)), new Date(), [], leser)) teile.push(teil);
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

  it("nennt in der Verfahrensdokumentation weder Adressen noch Sicherungsziel oder Datenbankanmeldung", async () => {
    const voll = archive.inhaber!["verfahrensdokumentation.md"]!;
    const kanzlei = archive.steuerberatung!["verfahrensdokumentation.md"]!;
    const [rolle] = await sql<{ login: string }[]>`select session_user as login`;
    const angaben = [
      "dokumente.example.com",
      "pruefwert@example.com",
      "sicherung.example.com",
      "pruefung.example.com",
      "fehler.example.com",
      `als „${rolle!.login}“`,
    ];
    for (const angabe of angaben) {
      expect(voll, angabe).toContain(angabe);
      expect(kanzlei, angabe).not.toContain(angabe);
    }
    expect(kanzlei).toContain("seit 02.11.2026 zusätzlich als Kopie an ein Dokumentenarchiv");
    expect(kanzlei).toContain("schickt den Prüfwert per E-Mail");
    expect(kanzlei).toContain("Letzter bestandener Test-Restore:");
    expect(kanzlei).toContain("Der letzte Test-Restore am");
    expect(kanzlei).toContain("Die Anwendung meldet sich bei der Datenbank mit");
  });
});
