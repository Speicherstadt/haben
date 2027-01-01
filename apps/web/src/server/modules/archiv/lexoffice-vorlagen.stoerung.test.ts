import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Abbruch, Gleichzeitigkeit und kaputte Antworten (#4518), aus der unabhängigen Prüfung
const T = JSON.parse(readFileSync(new URL("../../../../../../packages/import/test-fixtures/lexoffice/recurring-template.json", import.meta.url), "utf8"));
const LINE = T.lineItems[0];
const v = (id: string, over: Record<string, unknown> = {}) => ({ ...T, id, ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe.skipIf(!testDatabaseUrl)("Serienvorlagen aus Lexware Office: Abbruch und Störungen (Postgres)", () => {
  let sql: postgres.Sql;
  let mod: typeof import("./lexoffice-vorlagen.ts");
  let pkg: typeof import("@haben/import");
  let importId: string;

  const run = async (templates: Record<string, unknown>[], detail?: (id: string) => Response | undefined, signal = new AbortController().signal) => {
    const calls: string[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const path = decodeURIComponent(new URL(String(input)).pathname.replace(/^\/v1/, ""));
      calls.push(path);
      if (path === "/recurring-templates") return json({ content: templates, last: true, totalPages: 1 });
      const id = path.slice("/recurring-templates/".length);
      return detail?.(id) ?? json(templates.find((t) => t.id === id));
    }) as typeof fetch;
    const client = new pkg.LexofficeClient({ apiKey: "schluessel", fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {}, signal });
    const progress = { failed: [] } as unknown as LexofficeImportProgress;
    const error = await mod.importLexofficeRecurring("test-user", importId, client, progress, signal).then(
      () => null,
      (e: unknown) => e as Error,
    );
    return { progress, error, calls };
  };
  const anzahl = async () =>
    (await sql`select (select count(*)::int from recurring_invoices) as r, (select count(*)::int from lexoffice_recurring_templates) as l`)[0];

  beforeAll(async () => {
    sql = await setupTestDb();
    mod = await import("./lexoffice-vorlagen.ts");
    pkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, payment_term_days)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03', 21)`;
    await sql`select set_config('haben.actor', 'test', false)`;
    await sql`insert into contacts (name, is_customer, lexoffice_id) values ('Musterbau GmbH', true, ${T.address.contactId})`;
    const [row] = await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`;
    importId = row!.id as string;
  }, 60_000);
  beforeEach(async () => {
    await sql`delete from lexoffice_recurring_templates`;
    await sql`delete from recurring_invoices`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it("zwei gleichzeitige Läufe legen jede Vorlage einmal an", async () => {
    const [a, b] = await Promise.all([run([T, v("zwei")]), run([T, v("zwei")])]);
    expect([a.progress.failed, b.progress.failed]).toEqual([[], []]);
    expect(a.progress.lexofficeRecurring!.imported + b.progress.lexofficeRecurring!.imported).toBe(2);
    expect(await anzahl()).toEqual({ r: 2, l: 2 });
  });

  it("Abbruch zwischen zwei Vorlagen endet den Lauf; der nächste holt nur den Rest", async () => {
    const c = new AbortController();
    const abortAtSecond = (id: string) => {
      if (id === "zwei") c.abort();
      return undefined;
    };
    const first = await run([T, v("zwei"), v("drei")], abortAtSecond, c.signal);
    expect(first.error).not.toBeNull();
    expect(first.progress.failed).toEqual([]);
    const second = await run([T, v("zwei"), v("drei")]);
    expect(second.progress.failed).toEqual([]);
    expect(await anzahl()).toEqual({ r: 3, l: 3 });
  });

  it("403 bei der ersten Vorlage ist ein offener Punkt, 500 und kaputte Antworten nur je Vorlage", async () => {
    const verboten = await run([T, v("zwei")], () => json({}, 403));
    expect(verboten.error).toBeNull();
    expect(verboten.progress.failed).toHaveLength(1);
    expect(verboten.calls).toHaveLength(2);
    const kaputt = await run([v("a"), v("b"), v("c"), T], (id) =>
      id === "a" ? json({}, 500) : id === "b" ? new Response("<html>") : id === "c" ? json({ id: "c", lineItems: "x" }) : undefined,
    );
    expect(kaputt.progress.failed).toHaveLength(3);
    expect(await anzahl()).toEqual({ r: 1, l: 1 });
  });

  it("scheitert das Anlegen, bleibt kein Nachweis: der nächste Lauf versucht es erneut", async () => {
    const zuViel = v("menge", { lineItems: [{ ...LINE, quantity: 1e12 }] });
    const { progress } = await run([zuViel]);
    expect(progress.failed).toHaveLength(1);
    expect(progress.failed[0]!.message).not.toContain("Interner Fehler");
    expect(await anzahl()).toEqual({ r: 0, l: 0 });
  });

  it("übernimmt eine Vorlage, deren gekürzter Text ein Emoji an der Grenze hat", async () => {
    const { progress } = await run([v("emoji", { lineItems: [LINE, { type: "text", description: `${"x".repeat(1999)}😀 Ende` }] })]);
    expect(progress.failed).toEqual([]);
    expect(await anzahl()).toEqual({ r: 1, l: 1 });
  });

  it("fremde Schlüssel in der Antwort ändern weder Aktiv noch Versand; das Nachweis-Update steht im Audit-Log", async () => {
    const boese = JSON.parse(
      JSON.stringify(v("boese", { active: true, mode: "festschreiben", sendByMail: true })).replace(/^\{/, '{"__proto__":{"active":true},'),
    );
    const { progress } = await run([boese]);
    expect(progress.failed).toEqual([]);
    expect(await sql`select active, mode, send_by_mail from recurring_invoices`).toEqual([{ active: false, mode: "entwurf", send_by_mail: false }]);
    const rows = await sql`select action, actor from audit_log where table_name = 'lexoffice_recurring_templates' order by id desc limit 2`;
    expect(rows.map((r) => r.action).sort()).toEqual(["INSERT", "UPDATE"]);
    expect(new Set(rows.map((r) => r.actor))).toEqual(new Set(["test-user"]));
    await expect(sql`truncate lexoffice_recurring_templates`).rejects.toThrow();
  });
});
