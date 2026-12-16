import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Gleichzeitige Beschlussvorlagen (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await sql?.end();
  });

  it("erstellt auch mit vollständig belegtem Verbindungspool Beschlussvorlagen", async () => {
    await leeren(sql)`truncate employees, payslips, journal_entries, year_closings, shareholder_resolutions, corporate_tax_inputs, company cascade`;
    await sql`insert into company (id, name, bundesland, rechtsform, kontenrahmen, sitz, registergericht, registernummer)
      values (1, 'Nordlicht Software GmbH', 'BY', 'gmbh', 'SKR04', 'Bremen', 'Amtsgericht Bremen', 'HRB 12345 HB')`;
    const { closeYear } = await import("../jahresabschluss/index.ts");
    const { erstelleBeschluss } = await import("./gesellschafterbeschluss.ts");
    await closeYear("parallel-test", 2025, "2026-06-30");
    const input = {
      year: 2025,
      gesellschafter: "Erika Muster",
      ort: "Bremen",
      datum: "2026-06-30",
      fassungDatum: "2026-06-25",
      fassungBezeichnung: "Jahresabschluss 2025 mit Bilanz, GuV und Angaben",
      alleinigerGesellschafter: true as const,
      geprueft: true as const,
    };
    const [database] = await sql<{ name: string }[]>`select current_database() as name`;
    const observer = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locked = sql.begin(async (tx) => {
      await tx`select haben_lock_audit_chain()`;
      started();
      await gate;
    });
    const finished: unknown[] = [];
    const attempts: Promise<void>[] = [];
    try {
      await Promise.race([ready, locked]);
      // Alle zehn Verbindungen des App-Pools (db/index.ts) warten zunächst auf dieselbe Audit-Sperre.
      for (let i = 0; i < 10; i++) {
        attempts.push(
          erstelleBeschluss("parallel-test", input, "2026-06-30")
            .catch((error: unknown) => error)
            .then((result) => {
              finished.push(result);
            }),
        );
      }
      await vi.waitFor(
        async () => {
          const [r] = await observer`select count(*)::int as n from pg_stat_activity
          where datname = ${database!.name} and wait_event = 'advisory'`;
          expect(r!.n).toBe(10);
        },
        { timeout: 5000 },
      );
      release();
      await locked;
      await vi.waitFor(() => expect(finished).toHaveLength(10), { timeout: 5000 });
      expect(finished.every((r) => typeof r === "string")).toBe(true);
      expect(await sql`select id from shareholder_resolutions`).toHaveLength(10);
    } finally {
      release();
      await locked;
      // Auch beim roten Lauf aufräumen: wartende Versuche abbrechen, damit die erste Transaktion weiterkommt.
      await observer`select pg_cancel_backend(pid) from pg_stat_activity
        where datname = ${database!.name} and wait_event = 'advisory'`;
      await Promise.all(attempts);
      await observer.end();
    }
  }, 20000);
});
