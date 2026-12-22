import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import verlauf from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/bookkeeping-settings-history.json" with { type: "json" };
import gewinn from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/profit-and-loss.json" with { type: "json" };
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * Verlauf der Buchhaltungseinstellungen und Gewinnermittlung je Jahr aus sevDesk (#3629): Archiv, Hinweise und Vergleich im
 * Abgleich je Jahr. Verlauf wie am echten Konto (Soll bis 29.12.2023, dann Ist); Gewinnermittlung aus der Fixture, für 2023
 * und 2024 jeweils dieselbe Antwort, Belege erfunden.
 */

const TOKEN = "0123456789abcdef0123456789abcdef";
const RUN = "00000000-0000-4000-8000-0000000000aa";

describe.skipIf(!testDatabaseUrl)("Einstellungen und Gewinnermittlung aus sevDesk (Postgres)", { timeout: 30_000 }, () => {
  let sevdesk: typeof import("./sevdesk.ts");
  let abgleich: typeof import("./umzug-abgleich.ts");
  let importPkg: typeof import("@haben/import");
  let sql: postgres.Sql;
  let calls: URL[] = [];
  let status: Record<string, number> = {};
  /** startDate eines Jahres, dessen Gewinnermittlung `failResponse` liefert */
  let failStart: string | null = null;
  const kaputt = () => json({ error: { message: "kaputt" } }, 500);
  let failResponse = kaputt;
  /** Andere Antwort für 2024, um einen neuen Stand zu erzwingen */
  let gewinnAntwort2024: object | null = null;

  const fetchFn = sevdeskFakeFetch(({ path, url, list, headers }) => {
    if (headers.get("authorization") !== TOKEN) return json({ error: { message: "Authentication required" } }, 401);
    if (status[path]) return json({ error: { message: "kaputt" } }, status[path]);
    if (path === "/SevClientBookkeepingSettingsHistory") return list(verlauf.objects);
    if (path === "/Aggregator/getProfitAndLossCalculation") {
      calls.push(url);
      if (url.searchParams.get("startDate") === failStart) return failResponse();
      if (gewinnAntwort2024 && url.searchParams.get("startDate") === "1704063600") return json(gewinnAntwort2024);
      return json(url.searchParams.get("actualTaxation") === "true" ? gewinn["2024-true"] : gewinn["2023-false"]);
    }
  });

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    abgleich = await import("./umzug-abgleich.ts");
    importPkg = await import("@haben/import");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Einnahme brutto 1.190 € mit einer Zahlung; Ausgabe 119 € */
  async function beleg(lexofficeId: string, direction: "einnahme" | "ausgabe", date: string, net: number, paid: string | null) {
    const tax = Math.round(net * 0.19);
    const [v] = await sql`insert into lexoffice_vouchers
      (lexoffice_id, source, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      values (${lexofficeId}, 'sevdesk', ${RUN}, ${direction === "einnahme" ? "invoice" : "purchaseinvoice"}, ${direction}, ${lexofficeId}, ${date},
      ${paid ? "paid" : "open"}, 'Kunde', ${net}, ${tax}, ${net + tax}, ${JSON.stringify([{ rate: 1900, net, tax }])}::jsonb, '[]',
      ${JSON.stringify({ status: paid ? "balanced" : "open", openAmount: paid ? 0 : net + tax, paidDate: paid, items: [], history: "sevdesk" })}::jsonb,
      '{"taxType":"default"}') returning id`;
    if (paid) {
      await sql`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, transaction_id, account_id, account_name, date, amount, raw)
        values (${v!.id}, ${RUN}, 'sevdesk', ${`log-${lexofficeId}`}, ${`tx-${lexofficeId}`}, '501', 'Girokonto', ${paid}, ${net + tax}, '{}')`;
    }
  }

  async function reset(versteuerung: "ist" | "soll", kontenrahmen = "SKR03") {
    await leeren(sql)`truncate sevdesk_list_snapshots, legacy_voucher_payments, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports,
      sevdesk_connection, archive_files, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
    await sql`insert into lexoffice_imports (id, source, status, progress) values (${RUN}, 'sevdesk', 'fertig', '{}')`;
    // 2023: Rechnung im März bezahlt, eine vom Dezember erst im Januar 2024; Ausgabe im Mai
    await beleg("invoice/1", "einnahme", "2023-03-10", 2_000_000, "2023-03-20");
    await beleg("invoice/2", "einnahme", "2023-12-20", 100_000, "2024-01-10");
    await beleg("voucher/3", "ausgabe", "2023-05-02", 40_000, "2023-05-02");
    await beleg("voucher/4", "ausgabe", "2024-02-01", 10_000, "2024-02-03");
    calls = [];
    status = {};
    failStart = null;
    failResponse = kaputt;
    gewinnAntwort2024 = null;
    sevdesk.setSevdeskClientFactory((o) => new importPkg.SevdeskClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }

  async function abruf() {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    return (await sevdesk.latestSevdeskImport())!;
  }

  it.each(["SKR03", "SKR04"])("archiviert Verlauf und Gewinnermittlung je Jahr ohne die gezählten Belege (%s)", async (kontenrahmen) => {
    await reset("ist", kontenrahmen);
    const run = await abruf();
    expect(run.status).toBe("fertig");
    expect(run.progress.failed).toEqual([]);
    expect(run.progress.sevdeskLists).toMatchObject({ SevClientBookkeepingSettingsHistory: 5, ProfitAndLossCalculation: 2 });
    // Zum Jahresende stand sevDesk auf EÜR: actualTaxation true, Kalenderjahr wie die Web-App
    expect(calls.map((u) => [u.searchParams.get("startDate"), u.searchParams.get("endDate"), u.searchParams.get("actualTaxation")])).toEqual([
      ["1672527600", "1703977200", "true"],
      ["1704063600", "1735599600", "true"],
    ]);
    const rows = await sql<{ endpoint: string; raw: unknown }[]>`select endpoint, raw from sevdesk_list_snapshots order by endpoint`;
    expect(rows.find((r) => r.endpoint === "SevClientBookkeepingSettingsHistory")!.raw).toEqual(verlauf.objects);
    const pl = rows.find((r) => r.endpoint === "ProfitAndLossCalculation")!.raw as { year: number; euer: boolean; objects: unknown }[];
    expect(pl.map((e) => [e.year, e.euer])).toEqual([
      [2023, true],
      [2024, true],
    ]);
    expect(JSON.stringify(pl)).not.toContain("VoucherPos");
    // Audit-Log trägt die Zeilen; ein zweiter Abruf mit gleichen Antworten legt nichts an
    expect((await sql`select count(*)::int as n from audit_log where table_name = 'sevdesk_list_snapshots'`)[0]!.n).toBeGreaterThanOrEqual(2);
    await abruf();
    expect(await sql`select 1 from sevdesk_list_snapshots where endpoint in ('SevClientBookkeepingSettingsHistory', 'ProfitAndLossCalculation')`).toHaveLength(
      2,
    );
  });

  it("vergleicht die EÜR je Jahr nach Zu- und Abfluss und nennt die Differenz", async () => {
    await reset("ist");
    await abruf();
    const { years } = await abgleich.reconciliation();
    const y2023 = years.find((y) => y.year === 2023)!;
    expect(y2023.sevdeskEuer).toEqual({
      basis: "zufluss",
      unklar: 0,
      zeilen: [
        // Die Rechnung vom Dezember zählt erst 2024
        { label: "Einnahmen netto", haben: 2_000_000, sevdesk: 1_200_000 },
        { label: "Umsatzsteuer", haben: 380_000, sevdesk: 228_000 },
        { label: "Ausgaben netto", haben: 40_000, sevdesk: 473_825 },
        { label: "Vorsteuer", haben: 7_600, sevdesk: 60_000 },
        { label: "Gewinn", haben: null, sevdesk: 759_175 },
      ],
    });
    expect(years.find((y) => y.year === 2024)!.sevdeskEuer!.zeilen.slice(0, 3)).toEqual([
      { label: "Einnahmen netto", haben: 100_000, sevdesk: 1_200_000 },
      { label: "Umsatzsteuer", haben: 19_000, sevdesk: 228_000 },
      { label: "Ausgaben netto", haben: 10_000, sevdesk: 473_825 },
    ]);
  });

  it("nennt bei Ist in Haben die Soll-Zeit von sevDesk 2023, 2024 passt", async () => {
    await reset("ist");
    await abruf();
    const { years } = await abgleich.reconciliation();
    expect(years.find((y) => y.year === 2023)!.versteuerungHinweis).toBe(
      "In den Einstellungen von sevDesk 2023: Versteuerung Soll, ab 29.12.2023 Ist (Haben: Ist). sevDesk nennt den Tag der Änderung, nicht ab welchem Monat sie galt. Prüfe die Einstellungen in Haben. Haben stellt nichts selbst um.",
    );
    expect(years.find((y) => y.year === 2024)!.versteuerungHinweis).toBeNull();
  });

  it("nennt bei Soll in Haben beide Jahre", async () => {
    await reset("soll");
    await abruf();
    const { years } = await abgleich.reconciliation();
    expect(years.find((y) => y.year === 2023)!.versteuerungHinweis).toContain("Versteuerung Soll, ab 29.12.2023 Ist (Haben: Soll)");
    expect(years.find((y) => y.year === 2024)!.versteuerungHinweis).toContain("Versteuerung Ist (Haben: Soll)");
  });

  it("zeigt ohne Abruf nichts und lässt einen fehlgeschlagenen Teil im Fortschritt, der Umzug läuft weiter", async () => {
    await reset("ist");
    expect((await abgleich.reconciliation()).years.every((y) => y.sevdeskEuer === null && y.versteuerungHinweis === null)).toBe(true);
    status["/Aggregator/getProfitAndLossCalculation"] = 500;
    const run = await abruf();
    expect(run.status).toBe("fertig");
    expect(run.progress.failed.map((f) => f.number)).toEqual(["Gewinnermittlung 2023", "Gewinnermittlung 2024"]);
    const endpoints = (await sql`select endpoint from sevdesk_list_snapshots`).map((r) => r.endpoint);
    expect(endpoints).toContain("SevClientBookkeepingSettingsHistory");
    expect(endpoints).not.toContain("ProfitAndLossCalculation");
  });

  it("nimmt ohne frischen Verlauf den archivierten Stand für die Gewinnermittlung", async () => {
    await reset("ist");
    // Archiviert: sevDesk stand auf GuV; der Abruf des Verlaufs scheitert diesmal
    const guv = verlauf.objects.map((o) => ({ ...o, profitDeterminationMethod: "0" }));
    await sql`insert into sevdesk_list_snapshots (import_id, endpoint, raw) values (${RUN}, 'SevClientBookkeepingSettingsHistory', ${JSON.stringify(guv)}::jsonb)`;
    status["/SevClientBookkeepingSettingsHistory"] = 500;
    const run = await abruf();
    expect(run.progress.failed.map((f) => f.number)).toEqual(["Verlauf der Buchhaltungseinstellungen"]);
    expect(calls.map((u) => u.searchParams.get("actualTaxation"))).toEqual(["false", "false"]);
    // Nach Belegdatum verglichen
    const { years } = await abgleich.reconciliation();
    expect(years.find((y) => y.year === 2024)!.sevdeskEuer!.basis).toBe("belegdatum");
  });

  it("nennt die Einstellungen von sevDesk nicht für ein Jahr, in dem sevDesk nicht genutzt wurde", async () => {
    await reset("soll");
    // Nach dem Umzug: Kontoauszug 2025 im Archiv, in sevDesk gibt es 2025 nichts
    await sql`insert into archive_files (kind, year, filename, sha256, mime_type, size)
      values ('kontoauszug', 2025, 'konto-2025.pdf', 'abc2025', 'application/pdf', 1)`;
    await abruf();
    const { years } = await abgleich.reconciliation();
    expect(years.find((y) => y.year === 2024)!.versteuerungHinweis).toContain("Versteuerung Ist (Haben: Soll)");
    expect(years.find((y) => y.year === 2025)!.versteuerungHinweis).toBeNull();
  });

  it.each([
    ["scheitert", kaputt, ["Gewinnermittlung 2023"]],
    ["404 liefert", () => json({ error: { message: "Not found" } }, 404), []],
    ["eine leere Liste liefert", () => json({ objects: [] }), []],
  ])("speichert die übrigen Jahre, wenn eines %s, und behält dessen letzten Stand", async (_, response, failed) => {
    await reset("ist");
    await abruf();
    // 2023 scheitert beim zweiten Abruf, 2024 antwortet jetzt anders
    failStart = "1672527600";
    failResponse = response;
    gewinnAntwort2024 = { objects: { ...gewinn["2024-true"].objects, profit: { value: 1 } } };
    const run = await abruf();
    expect(run.progress.failed.map((f) => f.number)).toEqual(failed);
    const [latest] = await sql<{ raw: { year: number; objects: { profit: { value: number } } }[] }[]>`
      select raw from sevdesk_list_snapshots where endpoint = 'ProfitAndLossCalculation' order by created_at desc, id desc limit 1`;
    expect(latest!.raw.map((e) => [e.year, e.objects.profit.value === 1])).toEqual([
      [2023, false],
      [2024, true],
    ]);
    // Der Vergleich für 2023 bleibt stehen
    const { years } = await abgleich.reconciliation();
    expect(years.find((y) => y.year === 2023)!.sevdeskEuer!.zeilen[0]!.sevdesk).toBe(1_200_000);
  });
});
