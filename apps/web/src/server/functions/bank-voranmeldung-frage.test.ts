import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { auszugImportieren, auszugZeile, lastschriftFirma } from "../modules/auswertungen/test-lastschriften.ts";

/*
 * Jeder Weg, der im Bankabgleich eine Zahlung bucht, fragt vor einer Buchung in eine abgegebene Voranmeldung (#4413): „Zahlung
 * von Hand eintragen“, Sammelgutschrift und Rücklastschrift. Bei Ist entsteht die Umsatzsteuer erst mit der Zahlung (§ 13 Abs. 1
 * Nr. 1 Buchst. b UStG). Der Test führt die Handler der Server Functions aus und ersetzt die HTTP-Laufzeit.
 */

vi.mock("@tanstack/react-start", () => {
  const kette = { middleware: () => kette, validator: () => kette, handler: (handler: unknown) => handler };
  return { createServerFn: () => kette };
});
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

type Handler = (args: { data: object; context: { user: { id: string } } }) => Promise<unknown>;

describe.skipIf(!testDatabaseUrl)("Bankabgleich fragt vor einer Buchung in eine abgegebene Voranmeldung (Postgres, #4413)", () => {
  let sql: postgres.Sql;
  let vonHand: typeof import("./bank-von-hand.ts");
  let zuordnen: typeof import("./bank-zuordnen.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    vonHand = await import("./bank-von-hand.ts");
    zuordnen = await import("./bank-zuordnen.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const zuordnungen = async () => (await sql<{ n: number }[]>`select count(*)::int as n from allocations`)[0]!.n;
  const umsaetze = async () => (await sql<{ n: number }[]>`select count(*)::int as n from bank_transactions`)[0]!.n;
  const umsatzAm = async (tag: string) => (await sql<{ id: string }[]>`select id from bank_transactions where booking_date = ${tag}`)[0]!.id;
  const novemberAbgegeben = () =>
    sql`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (2026, 11, 'sent', 'manuell', now(), now())`;

  /** Ohne Bestätigung kommt die Rückfrage und nichts ist gebucht, mit dem Zeitraum geht derselbe Aufruf durch */
  async function fragtErst(fn: unknown, data: object, umsatzsteuer: number) {
    const aufruf = (voranmeldungen?: string[]) => (fn as Handler)({ data: { ...data, voranmeldungen }, context: { user: { id: "test-user" } } });
    const vorher = { zuordnungen: await zuordnungen(), umsaetze: await umsaetze() };
    expect(await aufruf()).toEqual({ status: "voranmeldung", betroffen: [{ year: 2026, month: 11, umsatzsteuer, vorsteuer: 0 }] });
    expect({ zuordnungen: await zuordnungen(), umsaetze: await umsaetze() }).toEqual(vorher);
    expect(await aufruf(["2026-11"])).not.toMatchObject({ status: "voranmeldung" });
    expect(await zuordnungen()).toBeGreaterThan(vorher.zuordnungen);
  }

  it.each(["SKR03", "SKR04"] as const)("%s, Ist: Zahlung von Hand eintragen", async (kontenrahmen) => {
    const { b, accountId } = await lastschriftFirma(sql, kontenrahmen, "ist");
    await novemberAbgegeben();
    const zahlung = {
      id: crypto.randomUUID(),
      bankAccountId: accountId,
      bookingDate: "2026-11-20",
      amount: 11_900,
      counterpartyName: "Nordwerk Software GmbH",
      purpose: `Rechnung ${b.number}`,
      counterpartyIban: "",
      reference: "",
      ziel: { kind: "invoice", invoiceId: b.id },
    };
    await fragtErst(vonHand.umsatzEintragenFn, zahlung, 1_900);
  });

  it.each(["SKR03", "SKR04"] as const)("%s, Ist: Sammelgutschrift und Rücklastschrift", async (kontenrahmen) => {
    const { a } = await lastschriftFirma(sql, kontenrahmen, "ist");
    await novemberAbgegeben();
    await auszugImportieren([auszugZeile("16.11.26", "SEPA-Lastschrift Sammler", "416,50", true)]);
    await fragtErst(zuordnen.allocateDirectDebitBatchFn, { transactionId: await umsatzAm("2026-11-16") }, 6_650);
    await auszugImportieren([auszugZeile("20.11.26", `RUECKLASTSCHRIFT AM04 KD-1042-01 Rechnung ${a.number}`, "-300,50", false)]);
    await fragtErst(zuordnen.allocateDirectDebitReturnFn, { transactionId: await umsatzAm("2026-11-20") }, -4_750);
  });
});
