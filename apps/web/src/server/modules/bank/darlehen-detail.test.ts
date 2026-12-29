import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Detailseite eines Darlehens (#325): Bestand heute und je Umsatz eine Zahlung mit ihren Teilen */

describe.skipIf(!testDatabaseUrl)("Darlehen mit seinen Zahlungen (Postgres, #325)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  const actor = "test-user";
  let konto: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, loans, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR04', 'ist', 'einzelunternehmen')`;
    konto = (await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE89370400440532013000" })).id;
  });

  const anlegen = (name: string) =>
    bank.createLoan(actor, { name, lender: "bank", term: "bis5", purpose: "betrieb", openingBalance: 20_000_00, openingDate: "2025-12-31" });

  async function umsatz(bookingDate: string, amount: number): Promise<string> {
    const purpose = `Darlehen ${crypto.randomUUID()}`;
    await bank.umsatzEintragen(actor, { id: crypto.randomUUID(), bankAccountId: konto, bookingDate, amount, counterpartyName: "Hausbank", purpose });
    return (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${purpose}`)[0]!.id;
  }

  type Teil = { part: "tilgung" | "zins"; amount: number };
  async function aufgeteilt(loanId: string, tag: string, teile: Teil[]): Promise<string> {
    const transactionId = await umsatz(
      tag,
      teile.reduce((summe, t) => summe + t.amount, 0),
    );
    await bank.allocateSplit(actor, { transactionId, parts: teile.map(({ part, amount }) => ({ kind: "darlehen", amount, darlehen: { loanId, part } })) });
    return transactionId;
  }

  /** Rate, im Dialog zuerst mit den Zinsen aufgeteilt */
  const rate = (loanId: string, tag: string, tilgung: number, zins: number) =>
    aufgeteilt(loanId, tag, [
      { part: "zins", amount: zins },
      { part: "tilgung", amount: tilgung },
    ]);

  it("nennt je Umsatz eine Zahlung, die jüngste zuerst, Tilgung vor Zinsen; andere Darlehen und Aufgehobenes fehlen", async () => {
    const loanId = await anlegen("Hausbank");
    const anderes = await anlegen("Sparkasse");
    const februar = await rate(loanId, "2026-02-28", -800_00, -40_00);
    const januar = await rate(loanId, "2026-01-31", -800_00, -42_00);
    await rate(anderes, "2026-02-15", -500_00, -10_00);
    const sonder = await umsatz("2026-03-15", -1_000_00);
    await bank.allocate(actor, { kind: "darlehen", transactionId: sonder, amount: -1_000_00, darlehen: { loanId, part: "tilgung" } });
    const aufgehoben = (await sql<{ id: string }[]>`select id from allocations where transaction_id = ${sonder}`)[0]!.id;
    await bank.reverseAllocation(actor, aufgehoben);

    const detail = await bank.loanDetail(loanId);
    expect(detail).toMatchObject({ loan: { id: loanId, name: "Hausbank", account: "3160", bestand: 18_400_00 } });
    expect(detail!.zahlungen).toEqual([
      {
        umsatz: februar,
        datum: "2026-02-28",
        betrag: -840_00,
        teile: [
          { teil: "tilgung", betrag: -800_00 },
          { teil: "zins", betrag: -40_00 },
        ],
      },
      {
        umsatz: januar,
        datum: "2026-01-31",
        betrag: -842_00,
        teile: [
          { teil: "tilgung", betrag: -800_00 },
          { teil: "zins", betrag: -42_00 },
        ],
      },
    ]);
  });

  it("fasst denselben Teil eines Umsatzes zusammen, etwa Zinsen auf zwei Kostenstellen", async () => {
    const loanId = await anlegen("Hausbank");
    await aufgeteilt(loanId, "2026-03-31", [
      { part: "zins", amount: -30_00 },
      { part: "zins", amount: -10_00 },
    ]);
    expect((await bank.loanDetail(loanId))!.zahlungen).toMatchObject([{ betrag: -40_00, teile: [{ teil: "zins", betrag: -40_00 }] }]);
  });

  it("kennt ein fremdes Darlehen nicht", async () => {
    await anlegen("Hausbank");
    expect(await bank.loanDetail(crypto.randomUUID())).toBeNull();
  });
});
