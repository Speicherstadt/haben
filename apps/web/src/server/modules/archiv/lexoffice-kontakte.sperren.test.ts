import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json } from "./test-sevdesk-api.ts";

// Kontakte, die jemand während des Abrufs löscht (#4517); alle Werte erfunden
describe.skipIf(!testDatabaseUrl)("Lexware Office: Kontaktdaten, Sperren (Postgres)", () => {
  const actor = "test-user";
  const ID = "00000000-0000-4000-8000-000000000001";
  let sql: postgres.Sql;
  let lexoffice: typeof import("./lexoffice.ts");
  let contacts: Record<string, unknown>[] = [];
  let firstPage: (() => Promise<void>) | null = null;
  let secondPage: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = await import("./lexoffice.ts");
    const { LexofficeClient } = await import("@haben/import");
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/v1/, "");
      if (path === "/profile") return json({ organizationId: "o", companyName: "Test" });
      if (path === "/posting-categories") return json([]);
      if (path !== "/contacts") return json({ content: [], last: true });
      if (url.searchParams.get("page") === "1") {
        await secondPage?.();
        return json({ content: [], last: true });
      }
      await firstPage?.();
      return json({ content: contacts, last: secondPage === null });
    }) as typeof fetch;
    lexoffice.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await lexoffice.saveApiKey(actor, "schluessel-1234567890-abcdefghij");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    firstPage = null;
    secondPage = null;
    await sql`delete from contact_notes`;
    await sql`delete from contact_persons`;
    await sql`delete from contacts`;
  });

  const waiting = () =>
    vi.waitFor(
      async () => {
        const [row] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
        expect(row!.n).toBe(1);
      },
      { timeout: 20_000 },
    );

  /** Startet einen zweiten Vorgang, kehrt nach seinem Schreiben zurück und schließt ihn ab, sobald der Abruf auf ihn wartet */
  async function parallel(write: (tx: postgres.TransactionSql) => Promise<unknown>) {
    let holding = () => {};
    const held = new Promise<void>((resolve) => (holding = resolve));
    const done = sql.begin(async (tx) => {
      await write(tx);
      holding();
      await waiting();
    });
    const result = done.then(
      () => "fertig",
      (error: unknown) => String(error),
    );
    await held;
    return { result };
  }

  async function run() {
    const thrown = await lexoffice.startImport(actor, { wait: true }).then(
      () => null,
      (error: Error) => error.message,
    );
    return thrown ?? (await lexoffice.latestImport())!.error ?? "fertig";
  }

  it("läuft durch, wenn ein bekannter Kontakt gerade gelöscht wird, während der Abruf ihn ergänzen will, und legt ihn neu an", async () => {
    const [row] = await sql`insert into contacts (name, lexoffice_id) values ('Stadt Beispiel', ${ID}) returning id`;
    contacts = [{ id: ID, company: { name: "Stadt Beispiel" }, phoneNumbers: { business: ["030 1"] } }];
    let other: { result: Promise<string> } | undefined;
    firstPage = async () => {
      other = await parallel((tx) => tx`delete from contacts where id = ${row!.id as string}`);
    };
    const imported = await run();
    expect([await other!.result, imported]).toEqual(["fertig", "fertig"]);
    expect(await sql`select lexoffice_id, telefon from contacts`).toEqual([{ lexoffice_id: ID, telefon: "030 1" }]);
  });

  it("läuft durch, wenn ein Kontakt gerade gelöscht wird, während der Abruf die Notizen schreibt", async () => {
    contacts = [
      { id: ID, company: { name: "Musterbau GmbH" }, note: "Hinterhof" },
      { id: ID.replace(/1$/, "2"), company: { name: "Beispiel AG" }, note: "Vorderhaus" },
    ];
    let other: { result: Promise<string> } | undefined;
    secondPage = async () => {
      other = await parallel((tx) => tx`delete from contacts where name = 'Musterbau GmbH'`);
    };
    const imported = await run();
    expect([await other!.result, imported]).toEqual(["fertig", "fertig"]);
    expect((await sql`select text from contact_notes`).map((n) => n.text)).toEqual(["Vorderhaus"]);
  });
});
