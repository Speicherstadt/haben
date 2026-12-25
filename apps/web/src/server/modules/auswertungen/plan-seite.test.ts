import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

vi.mock("../../today.ts", () => ({ today: () => "2027-02-15" }));

/* Planungsseite (#1611): gespeicherter Plan oder Vorschlag. Alle Daten sind erfunden. */
describe.skipIf(!testDatabaseUrl)("Planungsseite (Postgres, #1611)", () => {
  let sql: postgres.Sql;
  let auswertungen: typeof import("./index.ts");
  const VORGABEN = { verteilung: "saisonal", regler: 500, reglerJeKostenart: {} } as const;

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertungen = await import("./index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rechtsform: string) {
    await leeren(sql)`truncate business_plan_values, business_plans, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03', ${rechtsform})`;
  }

  beforeEach(() => firma("einzelunternehmen"));

  it("zeigt ohne Angabe das laufende Jahr mit Vorschlag und die planbaren Jahre", async () => {
    expect(await auswertungen.planSeite(undefined, VORGABEN)).toEqual({
      jahr: 2027,
      jahre: [2026, 2027, 2028],
      form: "form43",
      plan: null,
      vorschlag: { basis: null, zeilen: [], andereGewinnermittlung: false },
    });
  });

  it("zeigt einen gespeicherten Plan statt des Vorschlags", async () => {
    const { id } = await auswertungen.planAnlegen("test-user", 2028, { ...VORGABEN, basis: { von: "2026-01-01", bis: "2026-12-31" }, zeilen: [] });
    expect(await auswertungen.planSeite(2028, VORGABEN)).toMatchObject({ jahr: 2028, plan: { id, regler: 500 }, vorschlag: null });
  });

  it("schlägt in einem Jahr, das sich nicht planen lässt, nichts vor", async () => {
    expect(await auswertungen.planSeite(2024, VORGABEN)).toMatchObject({ jahr: 2024, plan: null, vorschlag: null });
  });

  it("nimmt für eine GmbH die Zeilen der Form 01", async () => {
    await firma("gmbh");
    expect((await auswertungen.planSeite(2027, VORGABEN)).form).toBe("form01");
  });
});
