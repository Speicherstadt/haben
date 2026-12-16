import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// TDD-Review #2389, Runde 4: berlinDay bei Sommerzeit, reinem Datum und ungültigem Wert
let sql: postgres.Sql;
let mocoWriteOffUnclear: typeof import("./moco-abgleich.ts").mocoWriteOffUnclear;

const writtenOff = (updatedAt: unknown) => ({
  source: "moco",
  status: "ausgebucht",
  date: "2025-05-10",
  gross: 119_000,
  raw: { updated_at: updatedAt },
  payment: {
    status: "balanced",
    openAmount: 0,
    paidDate: null,
    items: [{ type: "irrecoverableReceivable", date: "2025-05-10", amount: 119_000, account: null }],
  },
});

describe.skipIf(!testDatabaseUrl)("mocoWriteOffUnclear: Tag von updated_at, Runde 4 (Postgres)", () => {
  beforeAll(async () => {
    sql = await setupTestDb();
    ({ mocoWriteOffUnclear } = await import("./moco-abgleich.ts"));
  });
  afterAll(async () => {
    await sql?.end();
  });

  it("Sommerzeit: 22:00 UTC am 30.06. ist 00:00 am 01.07. in Deutschland, nach dem Stichtag 30.06.", () => {
    expect(mocoWriteOffUnclear(writtenOff("2025-06-30T22:00:00Z") as never, "2025-06-30")).toMatchObject({ open: 119_000 });
  });
  it("Sommerzeit: 21:59 UTC am 30.06. ist noch der 30.06.", () => {
    expect(mocoWriteOffUnclear(writtenOff("2025-06-30T21:59:59Z") as never, "2025-06-30")).toBeNull();
  });
  it("Winterzeit: 22:59 UTC am 31.12. ist noch der 31.12.", () => {
    expect(mocoWriteOffUnclear(writtenOff("2025-12-31T22:59:59Z") as never, "2025-12-31")).toBeNull();
  });
  it("reines Datum am Stichtag bleibt der Stichtag", () => {
    expect(mocoWriteOffUnclear(writtenOff("2025-12-31") as never, "2025-12-31")).toBeNull();
  });
  it("reines Datum nach dem Stichtag ist unklar", () => {
    expect(mocoWriteOffUnclear(writtenOff("2026-01-01") as never, "2025-12-31")).toMatchObject({ open: 119_000 });
  });
  it("Zeitangabe mit Versatz wird richtig gelesen", () => {
    expect(mocoWriteOffUnclear(writtenOff("2026-01-01T00:30:00+01:00") as never, "2025-12-31")).toMatchObject({ open: 119_000 });
  });
  it("ungültiger Wert und Zahl: keine Meldung, wie ohne updated_at", () => {
    expect(mocoWriteOffUnclear(writtenOff("kaputt") as never, "2025-12-31")).toBeNull();
    expect(mocoWriteOffUnclear(writtenOff(1_767_225_600_000) as never, "2025-12-31")).toBeNull();
  });
});
