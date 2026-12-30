import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json } from "./test-sevdesk-api.ts";

// Unabhängige Prüfung zu #4517; alle Werte erfunden
describe.skipIf(!testDatabaseUrl)("Lexware Office: Kontaktdaten, Prüfung (Postgres)", () => {
  const actor = "test-user";
  const ID = "00000000-0000-4000-8000-000000000001";
  let sql: postgres.Sql;
  let lexoffice: typeof import("./lexoffice.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let contacts: Record<string, unknown>[] = [];
  /** Läuft beim Abruf der ersten Seite nach den Kontakten, also vor dem Schreiben der Notizen */
  let secondPage: (() => Promise<void>) | null = null;
  /** Läuft, bevor der Abruf die Kontakte bekommt */
  let firstPage: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = await import("./lexoffice.ts");
    stammdaten = await import("../stammdaten/index.ts");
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
    secondPage = null;
    firstPage = null;
    await sql`delete from contact_notes`;
    await sql`delete from contact_persons`;
    await sql`delete from contacts`;
  });

  const result = async () => {
    const latest = (await lexoffice.latestImport())!;
    expect(latest.error).toBeNull();
    return latest.progress.failed.map((f) => `${f.number}: ${f.message}`);
  };
  async function run() {
    await lexoffice.startImport(actor, { wait: true });
    return result();
  }
  async function runBackup(contact: object) {
    const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const bytes = zipSync({
      "manifest.json": encode({ format: "haben-lexware-web", version: 1, part: 1, createdAt: "2026-11-02T10:00:00.000Z" }),
      "kontakte.json": encode([contact]),
    });
    await lexoffice.startWebImport(actor, [{ name: "teil-01.zip", bytes }], { wait: true });
    return result();
  }
  const notes = async () => (await sql`select text from contact_notes`).map((n) => n.text as string);

  it("behält die Käuferreferenz in der Notiz, wenn nach dem Abruf über die API die Sicherung kommt, die sie nicht nennt", async () => {
    contacts = [{ id: ID, company: { name: "Musterbau GmbH" }, note: "Hinterhof", xRechnung: { buyerReference: "Einkauf 9" } }];
    await run();
    expect((await notes()).sort()).toEqual(["Hinterhof", "Käuferreferenz: Einkauf 9"]);
    await runBackup({ id: ID, name: "Musterbau GmbH", contactType: "COMPANY", note: "Hinterhof" });
    expect((await notes()).sort()).toEqual(["Hinterhof", "Käuferreferenz: Einkauf 9"]);
  });

  it("nennt keinen leeren Empfänger, wenn neue Ansprechpartner die Vorauswahl der einzigen Person aufheben", async () => {
    const [row] = await sql`insert into contacts (name, lexoffice_id) values ('Stadt Beispiel', ${ID}) returning id`;
    await stammdaten.createContactPerson(actor, row!.id as string, { name: "Eva Eigen", email: "eva@amt.example" });
    contacts = [{ id: ID, company: { name: "Stadt Beispiel", contactPersons: [{ firstName: "Ole", lastName: "Probe" }] } }];
    expect(await run()).toEqual([expect.stringContaining("Angebote haben keinen vorausgewählten Empfänger mehr, bisher eva@amt.example. Passt")]);
  });

  it("verklemmt sich nicht mit einem Vorgang, der schon geschrieben hat und dann auf den Kontakt verweist", async () => {
    const [row] = await sql`insert into contacts (name, lexoffice_id) values ('Stadt Beispiel', ${ID}) returning id`;
    contacts = [{ id: ID, company: { name: "Stadt Beispiel" }, phoneNumbers: { business: ["030 1"] } }];
    // Der andere Vorgang hält die Audit-Kette, bevor der Abruf den ersten Kontakt sperrt
    let holding = () => {};
    const held = new Promise<void>((resolve) => (holding = resolve));
    let other: Promise<unknown> = Promise.resolve();
    firstPage = async () => {
      other = sql.begin(async (tx) => {
        await tx`insert into contacts (name) values ('Hält die Audit-Kette')`;
        holding();
        await vi.waitFor(
          async () => {
            const [waiting] = await sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
            expect(waiting!.n).toBe(1);
          },
          { timeout: 20_000 },
        );
        await tx`insert into contact_persons (contact_id, name, created_by) values (${row!.id as string}, 'Eva Eigen', ${actor})`;
      });
      other.catch(() => {});
      await held;
    };
    const imported = await run().then(
      () => "fertig",
      (error: Error) => error.message,
    );
    const [otherResult] = await Promise.allSettled([other]);
    expect([otherResult.status === "rejected" ? String(otherResult.reason) : "fertig", imported]).toEqual(["fertig", "fertig"]);
  });

  it("läuft durch, wenn jemand während des Abrufs einen Kontakt mit Notiz löscht", async () => {
    contacts = [
      { id: ID, company: { name: "Musterbau GmbH" }, note: "Hinterhof" },
      { id: ID.replace(/1$/, "2"), company: { name: "Beispiel AG" }, note: "Vorderhaus" },
    ];
    secondPage = async () => {
      const [row] = await sql`select id from contacts where name = 'Musterbau GmbH'`;
      await stammdaten.deleteContact(actor, row!.id as string);
    };
    await run();
    expect(await notes()).toEqual(["Vorderhaus"]);
  });

  it("nennt eine Bankverbindung aus der Sicherung nur, solange die IBAN in Haben fehlt", async () => {
    const contact = { id: ID, name: "Musterbau GmbH", contactType: "COMPANY", bankAccounts: [{ unbekannt: "x" }] };
    expect(await runBackup(contact)).toEqual([expect.stringContaining("Bankverbindungen stehen in der Sicherung")]);
    await sql`update contacts set iban = 'DE02120300000000202051'`;
    expect(await runBackup(contact)).toEqual([]);
  });
});
