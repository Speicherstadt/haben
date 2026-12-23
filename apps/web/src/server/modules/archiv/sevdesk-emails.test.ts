import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/emails.json" with { type: "json" };
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/** Die Testdaten sind anonym; Adressen, Text und Dateiname für die Prüfung des Exports stehen hier */
const EMAILS = fixture.Email.objects.map((e, i) => ({
  ...e,
  from: "buero@example.com",
  to: i === 0 ? "einkauf@example.org,buchhaltung@example.org" : "einkauf@example.org",
  text: "<p>Guten Tag</p>",
}));
const DOCUMENTS = fixture.Document.objects.map((d) => ({ ...d, filename: "Lageplan" }));

// #3629: aus sevDesk versendete E-Mails als Versandnachweis im Archiv und im Jahresexport
describe.skipIf(!testDatabaseUrl)("sevDesk: versendete E-Mails (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let emailExport: typeof import("./export-legacy-emails.ts");
  let archiveExport: typeof import("./export.ts");
  let emails: unknown[] = EMAILS;
  /** Status von /Email und der Anhänge je E-Mail, sonst 200 */
  const status = new Map<string, number>();
  const asked: string[] = [];

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    emailExport = await import("./export-legacy-emails.ts");
    archiveExport = await import("./export.ts");
    const { SevdeskClient } = await import("@haben/import");
    const failure = (key: string) => (status.has(key) ? json({ error: { message: "gesperrt" } }, status.get(key)) : null);
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, url, method, list }) => {
            expect(method).toBe("GET");
            if (path === "/Email") return failure("list") ?? list(emails);
            const email = path === "/Document" ? url.searchParams.get("object[id]") : null;
            if (!email) return undefined;
            expect(url.searchParams.get("object[objectName]")).toBe("Email");
            asked.push(email);
            return failure(email) ?? list(email === "8001" ? DOCUMENTS : []);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
    await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"failed":[],"files":0}', 'sevdesk')`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('invoice/5003', 'sevdesk', (select id from lexoffice_imports limit 1), 'invoice', 'einnahme', 'RE-1', '2025-12-31', 'open',
        'Kunde', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
  }, 30_000);

  beforeEach(() => {
    status.clear();
    asked.length = 0;
  });

  afterAll(async () => {
    await sql?.end();
  });

  async function run() {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    return (await sevdesk.latestSevdeskImport())!;
  }

  async function csvOf(year: number): Promise<string | null> {
    for await (const f of emailExport.sevdeskEmailFiles(year)) return new TextDecoder().decode(f.content as Uint8Array);
    return null;
  }

  it("ein Token ohne Recht auf /Email (403) meldet nur die E-Mails und bricht den Umzug nicht ab", async () => {
    status.set("list", 403);
    const lauf = await run();
    expect(lauf.status).toBe("fertig");
    expect(lauf.progress.failed.map((f) => f.number)).toEqual(["Versendete E-Mails"]);
    expect(asked).toEqual([]);
  });

  it("läuft mit einer Sicherung aus einem älteren Skript durch (410) und nennt die E-Mails", async () => {
    status.set("list", 410);
    const lauf = await run();
    expect(lauf.status).toBe("fertig");
    expect(lauf.progress.failed).toEqual([
      { lexofficeId: "email", number: "Versendete E-Mails", message: expect.stringContaining("Versendete E-Mails nicht abgerufen") },
    ]);
  });

  it.each([500, 403])("scheitern die Anhänge einer E-Mail (%s), bleiben die übrigen, und der nächste Abruf holt nur die fehlenden nach", async (code) => {
    await leeren(sql)`truncate sevdesk_list_snapshots`;
    status.set("8001", code);
    const erster = await run();
    expect(erster.status).toBe("fertig");
    expect(erster.progress.failed).toEqual([
      {
        lexofficeId: "emaildocument",
        number: "Anhänge der E-Mails",
        message: expect.stringContaining("Anhänge von einer E-Mail nicht abgerufen („Rechnung RE-1“)"),
      },
    ]);
    expect(asked).toEqual(["8001", "8002"]);
    // Der Nachweis sagt, dass etwas fehlt, statt „keine Anhänge“ zu behaupten
    expect(await csvOf(2025)).toContain(";nicht abgerufen;");
    expect(await csvOf(2026)).not.toContain("nicht abgerufen");
    status.clear();
    asked.length = 0;
    expect((await run()).progress.failed).toEqual([]);
    expect(asked).toEqual(["8001"]);
    asked.length = 0;
    await run();
    expect(asked).toEqual([]);
  });

  it("schreibt die E-Mails nach ihrem deutschen Kalendertag mit Bezug und Anhang in den Jahresexport", async () => {
    const in2025 = (await csvOf(2025))!;
    expect(in2025).toContain("2025-12-31;2025-12-31T22:40:00.000Z;buero@example.com;einkauf@example.org,buchhaltung@example.org;Rechnung RE-1;Rechnung;RE-1;");
    expect(in2025).toContain("Lageplan.pdf");
    expect(in2025).toContain(DOCUMENTS[0]!.contentHash);
    expect(in2025).not.toContain(";8002");
    // Auftrag nicht übernommen: Der Bezug bleibt leer, die Kennung steht da
    expect(await csvOf(2026)).toContain("2026-01-01;2025-12-31T23:10:00.000Z;buero@example.com;einkauf@example.org;Angebot;Auftrag;;");
    expect(await csvOf(2024)).toBeNull();
    expect(await archiveExport.exportYears()).toEqual(expect.arrayContaining([2025, 2026]));
  });

  it("behält eine E-Mail, die sevDesk später nicht mehr nennt, und bietet ihr Jahr an", async () => {
    emails = [{ ...EMAILS[1]!, id: "8003", create: "2019-05-02T10:00:00+02:00" }];
    await run();
    expect(await csvOf(2025)).toContain(";8001");
    expect(await csvOf(2019)).toContain(";8003");
    expect(await archiveExport.exportYears()).toContain(2019);
  });

  it("ändert nichts am Beleg und schreibt nichts in den Mailversand von Haben", async () => {
    const [beleg] = await sql`select status, gross from lexoffice_vouchers where lexoffice_id = 'invoice/5003'`;
    expect(beleg).toEqual({ status: "open", gross: 11900 });
    const [mails] = await sql`select count(*)::int as n from mail_log`;
    expect(mails!.n).toBe(0);
  });
});
