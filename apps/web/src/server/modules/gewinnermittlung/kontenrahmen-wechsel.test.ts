import { ACCOUNTS } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Der Kontenrahmen wechselt nur zum Jahreswechsel: Bestände des früheren schlägt der Entwurf nicht vor, er nennt sie daneben (#3858) */
describe.skipIf(!testDatabaseUrl)("Bilanzbeginn nach einem Wechsel des Kontenrahmens (#3858, Postgres)", () => {
  let sql: postgres.Sql;
  let wechsel: typeof import("./index.ts");
  let ledger: typeof import("../buchhaltung/index.ts");
  const HEUTE = "2026-12-23";

  beforeAll(async () => {
    sql = await setupTestDb();
    wechsel = await import("./index.ts");
    ledger = await import("../buchhaltung/index.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate accounting_transitions, year_closings, annual_submissions, bank_accounts, assets, cash_entries, journal_lines, journal_entries, own_accounts, company cascade`;
    await sql`insert into company (id, name, rechtsform, kontenrahmen) values (1, 'Musterbetrieb', 'einzelunternehmen', 'SKR03')`;
  });

  async function buchen(date: string, soll: string, haben: string, betrag: number) {
    const { withActor } = await import("../../db/actor.ts");
    await withActor("test:Kontenrahmen", async (tx) =>
      ledger.post(tx, await ledger.openBooks(tx), {
        date,
        description: "Musterbuchung",
        sourceType: "manuell",
        sourceId: crypto.randomUUID(),
        lines: [
          { account: soll, debit: betrag, credit: 0, taxCode: null },
          { account: haben, debit: 0, credit: betrag, taxCode: null },
        ],
      }),
    );
  }
  const rahmen = (kr: "SKR03" | "SKR04") => sql`update company set kontenrahmen = ${kr}::kontenrahmen`;
  const entwurf = (kind: "wechsel" | "direkt" = "wechsel") => wechsel.bilanzEntwurf({ year: 2026, kind }, HEUTE);

  it.each([
    ["SKR03", "SKR04"],
    ["SKR04", "SKR03"],
  ] as const)("%s → %s: nennt jeden Bestand mit Konto, Name und Betrag, rechnet aber keinen um", async (alt, neu) => {
    const k = ACCOUNTS[alt];
    await rahmen(alt);
    await buchen("2025-12-30", k.geldtransit, k.bank, 100_000);
    await buchen("2025-12-30", k.vorsteuer[1900], k.verbindlichkeiten, 1_900);
    // Privat- und Erfolgskonten sind keine Bestände, ein ausgeglichenes Konto auch nicht
    await buchen("2025-12-30", k.privatentnahmen, alt === "SKR03" ? "8400" : "4400", 5_000);
    await buchen("2025-12-30", k.forderungen, k.privateinlagen, 700);
    await buchen("2025-12-31", k.privatentnahmen, k.forderungen, 700);
    expect((await entwurf()).frueher).toBeNull();

    await rahmen(neu);
    const e = await entwurf();
    expect(e.balances).toEqual([]);
    expect(e.corrections).toEqual([]);
    const bestand = (account: string, saldo: number) => ({ account, saldo, name: ledger.accountName(alt, account) });
    expect(e.frueher?.kontenrahmen).toBe(alt);
    expect(e.frueher?.balances).toEqual(
      [bestand(k.geldtransit, 100_000), bestand(k.bank, -100_000), bestand(k.vorsteuer[1900], 1_900), bestand(k.verbindlichkeiten, -1_900)].sort((x, y) =>
        x.account < y.account ? -1 : 1,
      ),
    );
    expect(e.frueher?.balances.every((r) => r.name !== "")).toBe(true);
    // Die alten Buchungen gibt es nur beim Wechsel; beim direkten Einstieg bleibt es bei der Sperre
    expect((await entwurf("direkt")).frueher).toBeNull();
  });

  it("nennt ein Bankkonto nicht, dessen Kontostand schon im Entwurf steht", async () => {
    await buchen("2025-12-30", ACCOUNTS.SKR03.geldtransit, ACCOUNTS.SKR03.bank, 100_000);
    await rahmen("SKR04");
    const [bank] = await sql`insert into bank_accounts (name, iban) values ('Hausbank', 'DE02120300000000202051') returning id`;
    expect((await entwurf()).frueher?.balances.map((r) => r.account)).toEqual(["1200", "1360"]);

    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped, period_from, period_to, opening_balance)
      values (${bank!.id}, 'Muster.xml', 'muster', 'camt053', 0, 0, '2025-12-01', '2025-12-31', 50000)`;
    const e = await entwurf();
    expect(e.balances).toEqual([{ account: ACCOUNTS.SKR04.bank, saldo: 50_000, name: "Bank" }]);
    expect(e.frueher).toEqual({ kontenrahmen: "SKR03", balances: [{ account: "1360", saldo: 100_000, name: "Geldtransit" }] });
  });

  it("Bestände beider Kontenrahmen: der heutige im Entwurf, der frühere daneben", async () => {
    await sql`update company set kontenrahmen = 'SKR04'`;
    await buchen("2024-12-30", ACCOUNTS.SKR04.geldtransit, ACCOUNTS.SKR04.privateinlagen, 30_000);
    await rahmen("SKR03");
    await buchen("2025-12-30", ACCOUNTS.SKR03.geldtransit, ACCOUNTS.SKR03.privateinlagen, 20_000);
    const e = await entwurf();
    expect(e.balances).toEqual([{ account: "1360", saldo: 20_000, name: "Geldtransit" }]);
    expect(e.frueher).toEqual({ kontenrahmen: "SKR04", balances: [{ account: "1460", saldo: 30_000, name: "Geldtransit" }] });
  });
});
