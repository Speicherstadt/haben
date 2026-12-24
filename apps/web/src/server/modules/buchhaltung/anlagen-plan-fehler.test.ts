import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Ein Abschreibungsplan, der sich nicht rechnen lässt (#3922): Die AfA fehlt dann in EÜR und Bilanz. Haben nennt Anlage und
 * Grund beim Buchen der AfA, in der Jahreserklärung und im Jahresabschluss.
 */

describe.skipIf(!testDatabaseUrl)("Nicht berechenbarer Abschreibungsplan (Postgres)", () => {
  let assets: typeof import("./assets.ts");
  let jahre: typeof import("../jahreserklaerung/index.ts");
  let ebilanz: typeof import("../jahreserklaerung/ebilanz.ts");
  let abschluss: typeof import("../jahresabschluss/abschluss.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const heute = "2027-02-01";
  const grund = "„Kaputt“: Nutzungsdauer fehlt";

  beforeAll(async () => {
    sql = await setupTestDb();
    assets = await import("./assets.ts");
    jahre = await import("../jahreserklaerung/index.ts");
    ebilanz = await import("../jahreserklaerung/ebilanz.ts");
    abschluss = await import("../jahresabschluss/abschluss.ts");
    stammdaten = await import("../stammdaten/index.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function reset(rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") {
    await leeren(sql)`truncate audit_log, audit_chain, year_closings, asset_depreciations, assets, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform)
      values (1, 'Testfirma', 'ist', 'SKR03', 'BY', ${rechtsform})`;
  }

  /** Lineare Anlage; ohne Nutzungsdauer lässt sich ihr Plan nicht rechnen, die Datenbank lässt sie zu */
  const anlage = (name: string, months: number | null, acquisitionDate = "2026-03-01", disposalDate: string | null = null) =>
    sql`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months, disposal_date)
      values (${name}, 'sonstiges', 'linear', '0490', ${acquisitionDate}, 120000, ${months}, ${disposalDate})`;

  const euerTexte = async (year: number) => (await jahre.annualOverview(year, heute)).euer.issues.filter((i) => i.text.includes("Abschreibungsplan"));

  it("AfA buchen nennt Anlage und Grund und bucht auch die übrigen nicht", async () => {
    await reset();
    await anlage("Gesund", 60);
    await anlage("Kaputt", null);
    await expect(assets.bookDepreciation(actor, 2026, heute)).rejects.toThrow(grund);
    expect(await sql`select * from asset_depreciations`).toHaveLength(0);
  });

  it("allein nennt sie den Grund statt „keine AfA“", async () => {
    await reset();
    await anlage("Kaputt", null);
    await expect(assets.bookDepreciation(actor, 2026, heute)).rejects.toThrow(grund);
  });

  it("die Anlage EÜR meldet sie als Fehler, die Liste lädt weiter", async () => {
    await reset();
    await anlage("Gesund", 60);
    await anlage("Kaputt", null);
    expect(await assets.listAssets(2026)).toHaveLength(2);
    expect(await euerTexte(2026)).toEqual([expect.objectContaining({ tone: "fehler", text: expect.stringContaining(grund) })]);
  });

  it("GmbH: Jahresabschluss und E-Bilanz melden sie", async () => {
    await reset("gmbh");
    await anlage("Kaputt", null);
    const fehler = expect.arrayContaining([expect.objectContaining({ tone: "fehler", text: expect.stringContaining(grund) })]);
    expect(await abschluss.jahresabschluss(2026, heute)).toMatchObject({ issues: fehler });
    expect((await ebilanz.ebilanzDaten(2026, await stammdaten.loadCompany())).issues).toEqual(fehler);
    await expect(abschluss.closeYear(actor, 2026, heute)).rejects.toThrow(grund);
  });

  it("ausgeschiedene, voll abgeschriebene und spätere Anlagen lösen nichts aus", async () => {
    await reset();
    await anlage("Gesund", 60);
    // Regulär leer in 2026: 2023 abgeschrieben bzw. 2024 ausgeschieden
    await anlage("Alt", 12, "2022-01-01");
    await anlage("Weg", 60, "2023-01-01", "2024-05-01");
    // Berührt 2026 nicht: vor dem Jahr ausgeschieden bzw. erst danach angeschafft
    await anlage("Kaputt weg", null, "2023-01-01", "2025-05-01");
    await anlage("Kaputt später", null, "2027-01-01");
    expect(await euerTexte(2026)).toEqual([]);
    expect((await assets.listAssets(2026)).map((a) => a.planProblem)).toEqual([null, null, null, null, null]);
    await sql`delete from assets where name in ('Alt', 'Weg')`;
    expect(await assets.bookDepreciation(actor, 2026, heute)).toEqual({ booked: 1, vehicles: 0 });
  });
});
