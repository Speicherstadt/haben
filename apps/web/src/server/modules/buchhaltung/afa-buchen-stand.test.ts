import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Was „AfA … buchen“ im Jahr bucht und ob es jetzt geht: für die Rückfrage auf Anlagen und Jahreserklärung (#2884) */
describe.skipIf(!testDatabaseUrl)("afaBuchenStand (Postgres, #2884)", () => {
  let assets: typeof import("./assets.ts");
  let auswertung: typeof import("./assets-auswertung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("./assets.ts");
    auswertung = await import("./assets-auswertung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate asset_depreciations, assets, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'ist', 'SKR03', 'BY')`;
  });

  // Übernommen mit Restbuchwert: 72 Monate ab Januar 2024, ab 2026 noch 48 Monate zu je 50.000 Cent
  const takeover = {
    name: "Werkzeugwagen",
    kind: "sonstiges" as const,
    method: "linear" as const,
    acquisitionDate: "2024-01-10",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    openingDate: "2026-01-01",
    openingBookValue: 2_400_000,
    disposalDate: null,
    note: "",
  };

  it("nennt Zahl und Summe der offenen AfA und lässt sich ab dem 1. Dezember buchen", async () => {
    await assets.createAsset(actor, takeover);
    await assets.createAsset(actor, { ...takeover, name: "Prüfkoffer", cost: 720_000, openingBookValue: 480_000 });

    expect(await auswertung.afaBuchenStand(2026, "2026-12-01")).toEqual({ jahr: 2026, anlagen: 2, summe: 720_000, fahrzeuge: [], buchbar: true });
    expect((await auswertung.afaBuchenStand(2026, "2026-11-30")).buchbar).toBe(false);
  });

  it("lässt sich nicht buchen, solange im Vorjahr AfA offen ist, und danach schon", async () => {
    await assets.createAsset(actor, { ...takeover, openingDate: "2025-01-01", openingBookValue: 3_000_000 });

    expect(await auswertung.afaBuchenStand(2026, "2026-12-05")).toMatchObject({ anlagen: 1, buchbar: false });
    await assets.bookDepreciation(actor, 2025, "2026-12-05");
    expect(await auswertung.afaBuchenStand(2026, "2026-12-05")).toMatchObject({ anlagen: 1, summe: 600_000, buchbar: true });
  });

  it("ist nach dem Buchen leer", async () => {
    await assets.createAsset(actor, takeover);
    await assets.bookDepreciation(actor, 2026, "2026-12-05");

    expect(await auswertung.afaBuchenStand(2026, "2026-12-05")).toMatchObject({ anlagen: 0, summe: 0, fahrzeuge: [] });
  });
});
