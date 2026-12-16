import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// TDD-Review #2389, Runde 3. Die Funktion rechnet ohne Datenbank; moco-abgleich.ts lädt aber db, deshalb wie die Postgres-Tests
let sql: postgres.Sql;
let mocoWriteOffUnclear: typeof import("./moco-abgleich.ts").mocoWriteOffUnclear;

// RE-4: 1.190 € vom 10.05.2025, ausgebucht (map.ts: Rest als irrecoverableReceivable zum Rechnungsdatum)
const writtenOff = (updatedAt: string | undefined, items: { type: string; date: string | null; amount: number }[], date = "2025-05-10") => ({
  source: "moco",
  status: "ausgebucht",
  date,
  gross: 119_000,
  raw: updatedAt === undefined ? {} : { updated_at: updatedAt },
  payment: { status: "balanced", openAmount: 0, paidDate: null, items: items.map((i) => ({ ...i, account: null })) },
});

describe.skipIf(!testDatabaseUrl)("mocoWriteOffUnclear: Grenzfälle der Entscheidung in #2389 (Postgres)", () => {
  beforeAll(async () => {
    sql = await setupTestDb();
    ({ mocoWriteOffUnclear } = await import("./moco-abgleich.ts"));
  });
  afterAll(async () => {
    await sql?.end();
  });

  it("Teilzahlung vor und nach dem Stichtag: offen am Stichtag ist der Rest samt späterer Zahlung", () => {
    const v = writtenOff("2026-03-01T09:00:00Z", [
      { type: "payment", date: "2025-06-01", amount: 100_000 },
      { type: "payment", date: "2026-02-01", amount: 5_000 },
      { type: "irrecoverableReceivable", date: "2025-05-10", amount: 14_000 },
    ]);
    expect(mocoWriteOffUnclear(v as never, "2025-12-31")).toMatchObject({ open: 19_000, paidAfter: 5_000 });
  });

  it("updated_at genau am Stichtag: Ausbuchung wie archiviert", () => {
    const v = writtenOff("2025-12-31T10:00:00Z", [{ type: "irrecoverableReceivable", date: "2025-05-10", amount: 119_000 }]);
    expect(mocoWriteOffUnclear(v as never, "2025-12-31")).toBeNull();
  });

  it("Rechnung nach dem Stichtag: Regel greift nicht", () => {
    const v = writtenOff("2026-03-01T09:00:00Z", [{ type: "irrecoverableReceivable", date: "2026-01-10", amount: 119_000 }], "2026-01-10");
    expect(mocoWriteOffUnclear(v as never, "2025-12-31")).toBeNull();
  });

  // MOCO liefert updated_at in UTC („2018-10-17T09:33:46Z“, API-Doku). 23:30 UTC am 31.12. ist 00:30 am 01.01. in Deutschland
  it("Zeitzone: eine Änderung am 01.01. um 00:30 Uhr deutscher Zeit liegt nach dem Stichtag 31.12.", () => {
    const v = writtenOff("2025-12-31T23:30:00Z", [{ type: "irrecoverableReceivable", date: "2025-05-10", amount: 119_000 }]);
    expect(mocoWriteOffUnclear(v as never, "2025-12-31")).toMatchObject({ open: 119_000 });
  });

  it("ohne Rest (vor dem Stichtag voll bezahlt, trotzdem „ignored“): nichts ausgebucht, also nichts unklar", () => {
    const v = writtenOff("2026-03-01T09:00:00Z", [{ type: "payment", date: "2025-06-01", amount: 119_000 }]);
    expect(mocoWriteOffUnclear(v as never, "2025-12-31")).toBeNull();
  });
});
