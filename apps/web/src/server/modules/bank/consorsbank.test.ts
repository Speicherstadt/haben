import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/${name}`, import.meta.url)));

describe.skipIf(!testDatabaseUrl)("Consorsbank-CSV (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts cascade`;
  });

  it("fragt ohne gewähltes Konto nach dem Konto statt die Spaltenzuordnung anzubieten", async () => {
    const file = { bytes: fixture("consorsbank.csv"), filename: "Umsatzuebersicht.csv" };
    const fehler = await bank.importStatementFile(actor, file, null).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(bank.KontoWaehlenError);
    expect(fehler).not.toBeInstanceOf(bank.UnbekannteCsvError);
    expect((fehler as Error).message).toMatch(/nennt keine IBAN/);
  });

  it("importiert ohne Spaltenzuordnung als Consorsbank, übernimmt Salden und erkennt Dubletten", async () => {
    const konto = await bank.createAccount(actor, { name: "Consorsbank", iban: "DE60123456780012345678" });
    const file = { bytes: fixture("consorsbank.csv"), filename: "Umsatzuebersicht.csv" };
    const erster = await bank.importStatementFile(actor, file, konto.id);
    expect(erster).toMatchObject({
      accountId: konto.id,
      added: 6,
      skipped: 0,
      mitZuordnung: false,
      zuordnungGespeichert: false,
      warnings: ["1 vorgemerkter Umsatz wurde übersprungen."],
      quelle: null,
    });

    const [imp] = await sql`select format, opening_balance, closing_balance from bank_imports where bank_account_id = ${konto.id}`;
    expect(imp).toMatchObject({ format: "consorsbank-csv", opening_balance: 150_100, closing_balance: 342_860 });

    // Erneuter Import derselben Datei: keine Dubletten
    const zweiter = await bank.importStatementFile(actor, { ...file, filename: "Umsatzuebersicht-2.csv" }, konto.id);
    expect(zweiter).toMatchObject({ added: 0, skipped: 6, mitZuordnung: false, quelle: null });
  });

  it("nennt „Consorsbank“ in der Quellenwarnung beim Wechsel von einem anderen Format", async () => {
    const konto = await bank.createAccount(actor, { name: "Consorsbank", iban: "DE60123456780012345678" });
    const n26 = { bytes: fixture("n26.csv"), filename: "n26.csv" };
    await bank.importStatementFile(actor, n26, konto.id);
    // N26 deckt 2026-09-01 bis 2026-09-10 ab; Consorsbank-9spalten nutzt Jan 2026, 12-Spalten Sep 2026 — wir testen den Überlapp im September
    const sep = new TextDecoder()
      .decode(fixture("consorsbank.csv"))
      .replace("15.09.2026;15.09.2026;Alpenblick Media AG", "05.09.2026;05.09.2026;Alpenblick Media AG");
    const r = await bank.importStatementFile(actor, { bytes: new TextEncoder().encode(sep), filename: "consors.csv" }, konto.id);
    expect(r.quelle).toContain("N26");
    expect(r.quelle).toContain("Consorsbank");
  });
});
