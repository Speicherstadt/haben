import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Hinweis auf die Dauerfristverlängerung (#4345): wann Haben sie anbietet und was „Nicht mehr vorschlagen“ bewirkt */
describe.skipIf(!testDatabaseUrl)("Dauerfristverlängerung anbieten (Postgres)", () => {
  let dauerfrist: typeof import("./dauerfrist.ts");
  let anbieten: typeof import("./dauerfrist-anbieten.ts");
  let zeitraum: typeof import("./zeitraum.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    dauerfrist = await import("./dauerfrist.ts");
    anbieten = await import("./dauerfrist-anbieten.ts");
    zeitraum = await import("./zeitraum.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate vat_extension_dismissals, vat_extension_submissions, vat_extensions, vat_frequencies, vat_returns, journal_lines,
      journal_entries, company cascade`;
    await sql`insert into company (id, name, bundesland, versteuerung, kontenrahmen) values (1, 'Testfirma', 'BY', 'ist', 'SKR03')`;
  });

  const abgabe = (year: number, frequency: "monatlich" | "vierteljaehrlich" | "keine") => zeitraum.saveFrequency(actor, { year, fromMonth: 1, frequency });
  const bietetAn = async (year = 2027, heute = "2027-01-05") =>
    (await dauerfrist.dauerfristOverview(year, await zeitraum.loadFrequencies(), { bundesland: "BY", foundedOn: null }, heute)).anbieten;

  it.each(["monatlich", "vierteljaehrlich"] as const)("%s: solange ein Antrag für das Jahr noch geht", async (frequency) => {
    await abgabe(2027, frequency);
    expect(await bietetAn()).toBe(true);
    // Der Termin für Dezember bzw. das 4. Quartal ist der 10. Januar 2028
    expect(await bietetAn(2027, "2028-01-10")).toBe(true);
    expect(await bietetAn(2027, "2028-01-11")).toBe(false);
  });

  it("nicht bei Befreiung", async () => {
    await abgabe(2027, "keine");
    expect(await bietetAn()).toBe(false);
  });

  it("nicht mit eingetragener Verlängerung, auch nicht, wenn sie wieder beendet ist", async () => {
    await abgabe(2026, "vierteljaehrlich");
    await dauerfrist.saveDauerfrist(actor, { year: 2026, active: true, sondervorauszahlung: null, fromMonth: null });
    expect(await bietetAn()).toBe(false);
    await dauerfrist.saveDauerfrist(actor, { year: 2027, active: false, sondervorauszahlung: null, fromMonth: null });
    expect(await bietetAn()).toBe(false);
  });

  it("„Nicht mehr vorschlagen“ gilt für die Abgabeart, auch im nächsten Jahr; nach einem Wechsel fragt Haben einmal neu", async () => {
    await abgabe(2027, "monatlich");
    await anbieten.dauerfristNichtAnbieten(actor, "monatlich");
    // Ein zweiter Klick, etwa aus einem zweiten Tab
    await anbieten.dauerfristNichtAnbieten(actor, "monatlich");
    expect(await bietetAn()).toBe(false);
    expect(await bietetAn(2028, "2028-01-05")).toBe(false);

    await abgabe(2028, "vierteljaehrlich");
    expect(await bietetAn(2028, "2028-01-05")).toBe(true);
    await anbieten.dauerfristNichtAnbieten(actor, "vierteljaehrlich");
    expect(await bietetAn(2028, "2028-01-05")).toBe(false);

    await abgabe(2029, "monatlich");
    expect(await bietetAn(2029, "2029-01-05")).toBe(false);

    const audit = await sql`select actor, action from audit_log where table_name = 'vat_extension_dismissals'`;
    expect(audit).toHaveLength(2);
    expect(audit.every((zeile) => zeile.actor === actor)).toBe(true);
  });
});
