import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review #3955: auszugAnlegen ist seit #3867 eine Hülle um auszugEinliefern. Für die Oberfläche bleibt jede schon
 * hochgeladene Datei ein Fehler, auch wenn sie an einem anderen Konto hängt (Ergebnis `anderes_konto`). Erfundene Daten.
 */
const actor = "test-review";
const pdf = (text: string) => ({ bytes: new TextEncoder().encode(`%PDF-1.7\n${text}\n%%EOF`), filename: `${text}.pdf` });

describe.skipIf(!testDatabaseUrl)("Review #3955: auszugAnlegen in der Oberfläche", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  let konto: string;
  let anderes: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 120_000);
  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate bank_statement_cancellations, bank_statement_transactions, bank_statements, seals, bank_manual_entries,
      bank_neutralizations, allocations, import_sources, bank_transactions, bank_imports, psp_connections, bank_accounts,
      journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist')`;
    konto = (await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE45 1203 0000 1234 5678 90" })).id;
    anderes = (await bank.createAccount(actor, { name: "Tagesgeld", iban: "DE02 1203 0000 0000 2020 51" })).id;
  }, 30_000);

  const angaben = (bankAccountId: string) => ({
    bankAccountId,
    periodFrom: "2026-03-01",
    periodTo: "2026-03-31",
    number: "3/2026",
    openingBalance: null,
    closingBalance: null,
    transactionIds: [],
  });

  it("dieselbe Datei an einem anderen Konto: Fehler wie bisher, am anderen Konto entsteht nichts", async () => {
    const { id } = await bank.auszugAnlegen(actor, angaben(konto), pdf("maerz"));
    await expect(bank.auszugAnlegen(actor, angaben(anderes), pdf("maerz"))).rejects.toThrow("Diese Datei ist schon als Kontoauszug hochgeladen.");
    expect(await bank.auszugListe(anderes)).toEqual([]);
    expect((await bank.auszugListe(konto)).map((a) => a.id)).toEqual([id]);
  });
});
