import { readFileSync } from "node:fs";
import { parseStatement } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { eckdaten } from "./erster-import.ts";

const IBAN = "DE89370400440532013000";
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/${name}`, import.meta.url)));

describe("Eckdaten der ersten Datei (#4420)", () => {
  const auszug = { format: "n26-csv" as const, currency: "EUR", warnings: [], transactions: [] };

  it("gibt es zu einem leeren Auszug nicht", () => {
    expect(eckdaten({ ...auszug, periodFrom: "2026-10-01", periodTo: "2026-10-31", closingBalance: 100 })).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("Erster Dateiimport eines Kontos (Postgres, #4420)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  const summeImKonto = async (accountId: string) => {
    const [row] = await sql`select sum(amount)::int as summe, count(*)::int as anzahl from bank_transactions where bank_account_id = ${accountId}`;
    return row;
  };

  it("nennt mit Endsaldo auch den berechneten Stand davor, beim zweiten Import nichts mehr (DKB)", async () => {
    const datei = { bytes: fixture("dkb-neu.csv"), filename: "dkb.csv" };
    const erster = await bank.importStatement(actor, datei, null);
    const [gespeichert] = await sql`select period_from::text, period_to::text, opening_balance, closing_balance from bank_imports`;
    const [tage] = await sql`select min(booking_date)::text as von, max(booking_date)::text as bis from bank_transactions`;
    expect(erster.ersterImport).toEqual({
      ...(await summeImKonto(erster.accountId)),
      ...tage,
      salden: { davor: Number(gespeichert!.opening_balance), danach: Number(gespeichert!.closing_balance) },
    });
    expect(erster.ersterImport!.anzahl).toBeGreaterThan(1);
    expect((await bank.importStatement(actor, datei, erster.accountId)).ersterImport).toBeUndefined();
  });

  it("nennt die Tage der Umsätze, nicht den Zeitraum im Kopf der Datei", () => {
    const umsatz = (index: number, bookingDate: string) => ({ index, bookingDate, amount: 100, currency: "EUR", counterpartyName: "Kundin A", purpose: "" });
    const transactions = [umsatz(0, "2026-10-20"), umsatz(1, "2026-10-05")];
    expect(eckdaten({ format: "dkb-csv", currency: "EUR", warnings: [], transactions, periodFrom: "2026-10-01", periodTo: "2026-10-31" })).toMatchObject({
      von: "2026-10-05",
      bis: "2026-10-20",
    });
  });

  it("nennt die Eckdaten auch, wenn vorher nur ein Auszug ohne Umsätze und ohne Endsaldo da war", async () => {
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: IBAN });
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, added, skipped)
      values (${konto.id}, 'leer.csv', 'leer', 'ing-csv', '2020-01-01', '2020-01-31', 0, 0)`;
    const datei = { bytes: fixture("n26.csv"), filename: "n26.csv" };
    expect((await bank.importStatement(actor, datei, konto.id)).ersterImport).toMatchObject({ anzahl: 4 });
  });

  const n26 = (tag: string) =>
    new TextEncoder().encode(
      `"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"\n${tag},${tag},"Kundin A",,"Credit Transfer","Rechnung","Hauptkonto",100.00,,,\n`,
    );

  it("nennt nach einem Import mit Umsätzen, aber ohne Endsaldo nichts mehr (N26)", async () => {
    const konto = await bank.createAccount(actor, { name: "N26", iban: IBAN });
    const lade = (tag: string) => bank.importStatement(actor, { bytes: n26(tag), filename: `${tag}.csv` }, konto.id);
    expect((await lade("2026-10-01")).ersterImport).toMatchObject({ anzahl: 1 });
    const zweiter = await lade("2026-10-02");
    expect(zweiter.added).toBe(1);
    expect(zweiter.ersterImport).toBeUndefined();
  });

  it("nennt nach einem leeren Auszug mit Endsaldo nichts mehr: An ihm zeigt sich, ob Umsätze fehlen", async () => {
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: IBAN });
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, closing_balance, added, skipped)
      values (${konto.id}, 'leer.csv', 'leer', 'camt053', '2020-01-01', '2020-01-31', 10000, 0, 0)`;
    const datei = await bank.importStatement(actor, { bytes: n26("2026-10-01"), filename: "n26.csv" }, konto.id);
    expect(datei.added).toBe(1);
    expect(datei.ersterImport).toBeUndefined();
  });

  it("nennt die Eckdaten auch, wenn vorher Umsätze von Hand eingetragen sind", async () => {
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: IBAN });
    const { umsatzEintragen } = await import("./von-hand.ts");
    const eintrag = {
      id: crypto.randomUUID(),
      bankAccountId: konto.id,
      bookingDate: "2020-01-02",
      amount: 500,
      counterpartyName: "Kundin A",
      purpose: "Rechnung",
    };
    await umsatzEintragen(actor, eintrag);
    const erster = await bank.importStatement(actor, { bytes: fixture("n26.csv"), filename: "n26.csv" }, konto.id);
    expect(erster.ersterImport).toMatchObject({ anzahl: erster.added });
  });

  it("nennt bei einem Abruf keine Eckdaten: Niemand sieht seine Meldung", async () => {
    const konto = await bank.createAccount(actor, { name: "N26", iban: IBAN });
    const { withActor } = await import("../../db/actor.ts");
    const { storeStatement } = await import("./statement-import.ts");
    const statement = parseStatement(fixture("n26.csv"), "n26.csv");
    const abruf = await withActor(actor, (tx) => storeStatement(tx, statement, { filename: "Abruf", sha256: "abruf" }, konto.id));
    expect(abruf.added).toBe(4);
    expect(abruf.ersterImport).toBeUndefined();
  });

  it("nennt ohne Endsaldo Anzahl, Zeitraum und Summe (N26)", async () => {
    const konto = await bank.createAccount(actor, { name: "N26", iban: IBAN });
    const erster = await bank.importStatement(actor, { bytes: fixture("n26.csv"), filename: "n26.csv" }, konto.id);
    expect(erster.ersterImport).toMatchObject({ ...(await summeImKonto(konto.id)), salden: null });
  });

  it("übernimmt aus einer Datei, die mitten in einer Zeile endet, nichts und zählt sie nicht als ersten Import", async () => {
    const voll = fixture("dkb-neu.csv");
    const ende = voll.lastIndexOf(0x2c) + 1; // im letzten Betrag, hinter dem Komma
    await expect(bank.importStatementFile(actor, { bytes: voll.slice(0, ende), filename: "abgebrochen.csv" }, null)).rejects.toThrow(
      /^abgebrochen\.csv: Die Datei bricht in Zeile \d+ ab/,
    );
    expect(await sql`select 1 from bank_imports`).toHaveLength(0);
    expect(await sql`select 1 from bank_transactions`).toHaveLength(0);
    // Danach ist die vollständige Datei der erste Import
    expect((await bank.importStatementFile(actor, { bytes: voll, filename: "vollstaendig.csv" }, null)).ersterImport).toBeDefined();
  });

  it("nennt die Eckdaten auch mit Spaltenzuordnung, ohne die abgebrochene Zeile mitzuzählen", async () => {
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: IBAN });
    const bytes = new TextEncoder().encode("TagX;TextX;BetragX\n2026-10-01;Erste Zeile;-11,90\n2026-10-02;Zweite Zeile;-15,0");
    const mapping = { header: ["TagX", "TextX", "BetragX"], columns: { bookingDate: 0, purpose: 1, amount: 2 }, amountFormat: "de" as const };
    const erster = await bank.importCsvZuordnung(actor, { bytes, filename: "bank.csv" }, { accountId: konto.id, headerRow: 0, mapping });
    expect(erster.ersterImport).toEqual({ anzahl: 1, von: "2026-10-01", bis: "2026-10-01", summe: -1190, salden: null });
    expect(erster.warnings).toEqual([expect.stringMatching(/^Zeile 3 nicht übernommen: Die Datei bricht hier ab/)]);
  });
});
