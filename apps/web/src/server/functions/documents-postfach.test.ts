import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

vi.mock("@tanstack/react-start", async (orig) => {
  const chain = { middleware: () => chain, validator: () => chain, server: () => chain, client: () => chain, handler: (h: unknown) => h };
  return { ...(await orig<object>()), createServerFn: () => chain };
});

describe.skipIf(!testDatabaseUrl)("Belegseite: übersprungene Anhänge aus dem Postfach je Rolle (#4424)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 60_000);
  afterAll(async () => void (await sql?.end()));

  it("zeigt sie dem Inhaber auch ohne eingerichtetes Postfach, der Steuerberatung nicht", async () => {
    await leeren(sql)`truncate inbox_dismissals, inbox_messages, inbox_settings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
    await sql`insert into inbox_messages (message_id, sender, subject, skipped)
      values ('<4711@lieferant.example>', 'rechnung@lieferant.example', 'Ihre Rechnung 4711', array['Rechnung-4711.pdf: Die Datei ist leer.'])`;
    const { getDocuments } = await import("./documents.ts");
    const { beleglisteSchema } = await import("../../lib/belegliste.ts");
    const list = getDocuments as unknown as (args: { data: unknown; context: unknown }) => Promise<{ inbox: unknown; skippedMails: unknown }>;
    const as = (role: string) => list({ data: beleglisteSchema.parse({}), context: { user: { id: "u", role, name: "V" } } });

    expect(await as("inhaber")).toMatchObject({ inbox: null, skippedMails: { total: 1, mails: [{ subject: "Ihre Rechnung 4711" }] } });
    expect((await as("steuerberatung")).skippedMails).toBeNull();
  });
});
