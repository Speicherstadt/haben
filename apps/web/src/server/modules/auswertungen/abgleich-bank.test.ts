import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testfirma } from "./test-automatik.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Bank gegen Kontoauszug (#1116), Randfälle: Auszüge kommen nicht immer in zeitlicher Reihenfolge, etwa wenn erst der
 * laufende Monat und danach ältere Monate nachgeholt werden.
 */
describe.skipIf(!testDatabaseUrl)("Bank gegen Kontoauszug, Randfälle (Postgres)", () => {
  let bankAbgleich: typeof import("./abgleich-bank.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    bankAbgleich = await import("./abgleich-bank.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Ein Auszug und seine Umsätze in einer Transaktion, wie beim Import */
  async function auszug(konto: string, von: string, bis: string, anfang: number | null, umsaetze: [string, number][], format = "camt") {
    const ende = anfang === null ? null : anfang + umsaetze.reduce((s, [, b]) => s + b, 0);
    await sql.begin(async (tx) => {
      const [imp] =
        await tx`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped)
        values (${konto}, ${`auszug-${von}.xml`}, ${crypto.randomUUID()}, ${format}, ${von}, ${bis}, ${anfang}, ${ende}, ${umsaetze.length}, 0) returning id`;
      for (const [datum, betrag] of umsaetze)
        await tx`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, dedup_hash)
          values (${konto}, ${imp!.id}, ${datum}, ${betrag}, ${crypto.randomUUID()})`;
    });
  }

  async function girokonto() {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts cascade`;
    const [konto] = await sql`insert into bank_accounts (name, iban) values ('Girokonto', 'DE02120300000000202051') returning id`;
    return konto!.id as string;
  }

  it.each([
    ["SKR03", "ist", null],
    ["SKR04", "soll", 100_000],
  ] as const)(
    "zählt einen zugeordneten CSV-Nachimport vor einem alten verkürzten FinTS-Abruf nur einmal (%s, %s)",
    async (rahmen, steuer, anfang) => {
      await testfirma(sql, rahmen, steuer);
      const konto = await girokonto();
      // Januar angefordert, erst Februar geliefert. Die 500 € vom Januar stecken schon im berechneten Anfangssaldo.
      await auszug(konto, "2026-01-01", "2026-02-28", 150_000, [["2026-02-10", 12_345]], "fints");
      await auszug(konto, "2026-01-01", "2026-01-31", anfang, [["2026-01-15", 50_000]], "dkb-csv");
      const [zahlung] = await sql`select id from bank_transactions where bank_account_id = ${konto} and amount = 50000`;
      const { allocate } = await import("../bank/index.ts");
      await allocate("test-user", { kind: "privat", transactionId: zahlung!.id, amount: 50_000 });
      expect(await bankAbgleich.bankZeilen()).toEqual([]);
      // Nach dem Folgeabruf liegen auch die Umsätze der CSV ohne Salden vor dem letzten Abruf.
      await auszug(konto, "2026-03-01", "2026-03-31", 162_345, [["2026-03-15", -500]], "fints");
      expect(await bankAbgleich.bankZeilen()).toEqual([]);
      expect(await sql`select amount from allocations where transaction_id = ${zahlung!.id}`).toEqual([{ amount: 50_000 }]);
    },
    30_000,
  );

  it("findet eine echte Lücke zwischen nachgereichter CSV und verkürztem FinTS-Abruf centgenau", async () => {
    const konto = await girokonto();
    await auszug(konto, "2026-01-01", "2026-02-28", 150_000, [["2026-02-10", 12_345]], "fints");
    await auszug(konto, "2026-01-01", "2026-01-31", 100_001, [["2026-01-15", 50_000]], "dkb-csv");
    expect(await bankAbgleich.bankZeilen()).toMatchObject([{ zeitraum: "2026-02-28", journal: 162_346, auszug: 162_345 }]);
  });

  it("verwendet bei einem alten FinTS-Kontostand ohne Umsätze den Stichtag", async () => {
    const konto = await girokonto();
    await auszug(konto, "2026-01-01", "2026-02-28", 150_000, [], "fints");
    await auszug(konto, "2026-01-01", "2026-01-31", null, [["2026-01-15", 50_000]], "dkb-csv");
    await auszug(konto, "2026-03-01", "2026-03-31", 150_000, [["2026-03-15", 300]], "fints");
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  });

  it.each([true, false])("rechnet vorab bekannte Umsätze ohne Saldo beim verkürzten Folgeabruf nicht erneut ein (mit Buchung: %s)", async (mitBuchung) => {
    const konto = await girokonto();
    await auszug(konto, "2026-01-01", "2026-01-31", null, [["2026-01-31", 50_000]], "fints");
    // Der Folgeabruf überlappt den Januar, enthält aber weder die alte Buchung noch eine übersprungene Dublette.
    await auszug(konto, "2026-01-24", "2026-02-28", 150_000, mitBuchung ? [["2026-02-10", 12_345]] : [], "fints");
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  });

  it("zählt die beim Abruf schon bekannte erste Buchung auch dann, wenn der Abruf sie überspringt", async () => {
    const konto = await girokonto();
    await auszug(konto, "2026-02-01", "2026-02-10", null, [["2026-02-10", 500]], "dkb-csv");
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped)
      values (${konto}, 'Abruf', ${crypto.randomUUID()}, 'fints', '2026-01-01', '2026-02-28', 150000, 150500, 0, 1)`;
    await auszug(konto, "2026-01-01", "2026-01-31", null, [["2026-01-15", 50_000]], "dkb-csv");
    await auszug(konto, "2026-03-01", "2026-03-31", 150_500, [["2026-03-15", -200]], "fints");
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  });

  it("ein älterer Auszug, der nach dem neueren importiert wird, meldet keine Abweichung", async () => {
    const konto = await girokonto();
    // Erst Februar (Anfangssaldo 1.500,00 €), danach Januar nachgeholt (endet mit 1.500,00 €)
    await auszug(konto, "2026-02-01", "2026-02-28", 150_000, [["2026-02-10", 12_345]]);
    await auszug(konto, "2026-01-01", "2026-01-31", 100_000, [["2026-01-15", 50_000]]);
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  }, 30_000);

  it("zählt bei einem verkürzten FinTS-Abruf nur die erneut gelieferte Dublette", async () => {
    const konto = await girokonto();
    await auszug(
      konto,
      "2026-01-01",
      "2026-01-31",
      null,
      [
        ["2026-01-26", 50_000],
        ["2026-01-30", 500],
      ],
      "fints",
    );
    // Alter Folgeabruf ab 24.01., geliefert ab 30.01. Nur die 5 € vom 30.01. sind eine Dublette.
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped)
      values (${konto}, 'Abruf', ${crypto.randomUUID()}, 'fints', '2026-01-24', '2026-02-28', 150000, 150500, 0, 1)`;
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  });

  it("zählt einen schon im reinen FinTS-Endsaldo enthaltenen Umsatz am Stichtag nicht doppelt", async () => {
    const konto = await girokonto();
    await auszug(konto, "2026-01-30", "2026-01-30", 150_000, [], "fints");
    // Nachgereichte Datei bis einschließlich Freitag, der zugleich der Stichtag des Kontostands ist.
    await auszug(konto, "2026-01-30", "2026-01-30", 100_000, [["2026-01-30", 50_000]], "dkb-csv");
    expect(await bankAbgleich.bankZeilen()).toEqual([]);
  });
});
