import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Zeiten und Projekte in der Form der MOCO-API (activities, projects); Namen und Sätze erfunden
const KEY = "0123456789abcdef0123456789abcdef";
const PROJECTS = [
  { id: 501, name: "Relaunch Website", currency: "EUR", fixed_price: false },
  { id: 502, name: "Pauschale Pflege", currency: "EUR", fixed_price: true },
  { id: 503, name: "Altprojekt", currency: "EUR", fixed_price: false, active: false },
];
const zeit = (id: number, fields: Record<string, unknown> = {}) => ({
  id,
  date: "2026-10-14",
  seconds: 5400,
  worked_seconds: 5400,
  description: "Startseite",
  billed: false,
  billable: true,
  invoice_id: null,
  project: { id: 501, name: "Relaunch Website" },
  task: { id: 1, name: "Konzept" },
  customer: { id: 7, name: "Muster GmbH" },
  user: { id: 3, firstname: "Anna", lastname: "Muster" },
  hourly_rate: 85,
  timer_started_at: null,
  ...fields,
});

describe.skipIf(!testDatabaseUrl)("Offene Zeiten aus MOCO (Postgres)", () => {
  let sql: postgres.Sql;
  let zeiten: typeof import("./moco-zeiten.ts");
  let activities: unknown[];
  let paths: string[] = [];
  let failActivities = false;
  let rateLimited = false;
  let projects: Record<string, unknown>[] = PROJECTS;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    zeiten = await import("./moco-zeiten.ts");
    const moco = await import("./moco.ts");
    const importPkg = await import("@haben/import");
    await sql`select set_config('haben.actor', 'test', false)`;
    await sql`insert into contacts (name, is_customer, moco_id, hourly_rate_cents) values ('Muster GmbH', true, '7', 9000)`;
    await sql`insert into contacts (name, is_customer, moco_id, archived_at) values ('Alt GmbH', true, '8', now())`;
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      paths.push(url.pathname + url.search);
      if (url.pathname.endsWith("/session")) return json({ id: 1 });
      if (url.pathname.endsWith("/projects")) {
        const wanted = new Set(url.searchParams.get("ids")?.split(","));
        return json(projects.filter((p) => wanted.has(String(p.id))));
      }
      if (rateLimited) return new Response("", { status: 429, headers: { "retry-after": "120" } });
      if (url.pathname.endsWith("/activities")) return failActivities ? new Response("{}", { status: 403 }) : json(activities);
      return new Response("", { status: 404 });
    }) as typeof fetch;
    // Bei rateLimited gilt das sleep aus withMocoRequest, das über 30 s ablehnt
    moco.setMocoClientFactory((o) =>
      importPkg.createMocoClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: rateLimited ? 1 : 0, sleep: rateLimited ? o.sleep : async () => {} }),
    );
    await moco.saveMocoKey(actor, { domain: "firma", apiKey: KEY });
  }, 30_000);

  beforeEach(() => {
    paths = [];
    failActivities = false;
    rateLimited = false;
    projects = PROJECTS;
    activities = [
      zeit(9001),
      zeit(9002, { seconds: 1800, worked_seconds: 1800, hourly_rate: 0, user: null, task: null, project: null, description: "Telefonat" }),
      zeit(9003, { invoice_id: 7001 }),
      zeit(9004, { project: { id: 502, name: "Pauschale Pflege" } }),
      zeit(9005, { customer: { id: 8, name: "Alt GmbH" } }),
      zeit(9006, { customer: { id: 99, name: "Fremd AG" } }),
      zeit(9007, { project: { id: 503, name: "Altprojekt" } }),
    ];
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("holt nur abrechenbare, nicht abgerechnete Zeiten und zeigt je Kunde Anzahl, Dauer, Summe und was nicht geht", async () => {
    const plan = await zeiten.previewMocoTimes();
    expect(paths).toContain("/api/v1/activities?billable=true&billed=false");
    // Nur die Projekte der offenen Zeiten, nicht alle des Kontos
    expect(paths).toContain("/api/v1/projects?include_archived=true&ids=501,502,503");
    expect(plan.billed).toBeNull();
    // Zeiten aus archivierten Projekten nur gezählt, nicht als Fehler aufgeführt
    expect(plan.archived).toBe(1);
    expect(plan.ready).toBe(2);
    // 90 Minuten zu 85,00 € aus MOCO, 30 Minuten zum Satz des Kunden 90,00 €
    expect(plan.customers).toEqual([{ name: "Muster GmbH", entries: 2, minutes: 120, amountCents: 12_750 + 4500 }]);
    expect(plan.problems.map((p) => [p.timeId, p.reason])).toEqual([
      ["9004", expect.stringContaining("Festpreisprojekt")],
      ["9005", "Der Kunde ist archiviert."],
      ["9006", expect.stringContaining("nicht da")],
    ]);
    expect(await sql`select count(*)::int as n from service_entries`).toEqual([{ n: 0 }]);
  });

  it("legt die offenen Zeiten mit Mitarbeiter in der Tätigkeit und Quelle moco an", async () => {
    const result = await zeiten.importMocoTimes(actor);
    expect(result).toMatchObject({ created: 2, updated: 0 });
    expect(result.failed).toHaveLength(3);
    expect(await sql`select count(*)::int as n from service_entries where external_id = '9007'`).toEqual([{ n: 0 }]);
    const rows = await sql`select external_source, external_id, minutes, hourly_rate_cents, project, description from service_entries order by external_id`;
    expect(rows.map((r) => ({ ...r }))).toEqual([
      {
        external_source: "moco",
        external_id: "9001",
        minutes: 90,
        hourly_rate_cents: 8500,
        project: "Relaunch Website",
        description: "Anna Muster: Konzept – Startseite",
      },
      { external_source: "moco", external_id: "9002", minutes: 30, hourly_rate_cents: 9000, project: "", description: "Telefonat" },
    ]);
  });

  it("aktualisiert beim zweiten Lauf, statt zu verdoppeln", async () => {
    activities = [zeit(9001, { seconds: 7200, worked_seconds: 7200 })];
    expect(await zeiten.importMocoTimes(actor)).toMatchObject({ created: 0, updated: 1, failed: [] });
    expect(await sql`select external_id, minutes from service_entries order by external_id`).toEqual([
      { external_id: "9001", minutes: 120 },
      { external_id: "9002", minutes: 30 },
    ]);
  });

  it("holt keine Zeiten, solange ein Abruf aus MOCO läuft, und meldet Fehler von MOCO verständlich", async () => {
    await sql`insert into lexoffice_imports (source, status, progress) values ('moco', 'laeuft', '{}')`;
    try {
      await expect(zeiten.previewMocoTimes()).rejects.toThrow(/Abruf aus MOCO.*Zeiten/);
    } finally {
      await sql`delete from lexoffice_imports where status = 'laeuft'`;
    }
    failActivities = true;
    await expect(zeiten.previewMocoTimes()).rejects.toThrow(/^MOCO: /);
  });

  it("bricht ab, statt die Anfrage hängen zu lassen, wenn MOCO länger als 30 Sekunden bremst", async () => {
    rateLimited = true;
    await expect(zeiten.previewMocoTimes()).rejects.toThrow("MOCO bremst gerade die Anfragen. Hol die Zeiten in 2 Minuten.");
  });

  it("holt die Projekte in Gruppen zu 100 und erkennt auch das Festpreisprojekt der zweiten Gruppe", async () => {
    const ids = Array.from({ length: 150 }, (_, i) => 1000 + i);
    projects = ids.map((id) => ({ id, name: `Projekt ${id}`, currency: "EUR", fixed_price: id === 1140 }));
    activities = ids.map((id) => zeit(50_000 + id, { project: { id, name: `Projekt ${id}` } }));
    const plan = await zeiten.previewMocoTimes();
    expect(plan.problems).toEqual([{ timeId: "51140", customer: "Muster GmbH", reason: expect.stringContaining("Festpreisprojekt") }]);
    expect(plan.ready).toBe(149);
    expect(paths.filter((p) => p.includes("/projects"))).toHaveLength(2);
  });
});
