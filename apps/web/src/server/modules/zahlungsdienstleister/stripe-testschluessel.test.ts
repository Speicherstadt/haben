import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { StripeBalanceTransaction, StripeClient } from "@haben/import";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Testschlüssel von Stripe mit STRIPE_ALLOW_TEST_KEYS (#4175) gegen Postgres: ab Werk abgelehnt, erlaubt nur in ein eigenes
 * Konto mit der Kennung „…:test“, nie zusammen mit echten Umsätzen. Testmodus und Livemodus eines Stripe-Kontos melden dieselbe
 * Kennung (`acct_…`), deshalb antwortet der nachgebaute Client beiden Schlüsseln gleich.
 */

const LIVE = "rk_live_echtaaaaaaaa";
const TEST = "rk_test_probeaaaaaaaa";
const HEUTE = new Date("2026-11-07T10:00:00Z");
const actor = "test-user";

const zahlung = (id: string): StripeBalanceTransaction => ({
  id,
  amount: 2000,
  created: Math.floor(Date.parse("2026-11-05T10:00:00Z") / 1000),
  currency: "eur",
  description: `Zahlung ${id}`,
  fee: 0,
  net: 2000,
  reporting_category: "charge",
  source: null,
  status: "available",
  type: "charge",
});

describe.skipIf(!testDatabaseUrl)("Stripe-Testschlüssel (Postgres)", () => {
  let psp: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let e: ReturnType<typeof import("../../env.ts").env>;
  let sql: postgres.Sql;
  /** Schlüssel, mit denen Haben Stripe gefragt hat */
  const gefragt: string[] = [];

  const verbinden = (apiKey: string, name: string, rest: { id?: string; bankAccountId?: string } = {}) =>
    psp.speichereVerbindung(actor, { provider: "stripe", name, eingabe: { apiKey }, fetchFrom: "2026-11-01", ...rest });
  const zeile = async (id: string) => (await psp.ladeVerbindung(id))!.row;

  beforeAll(async () => {
    sql = await setupTestDb();
    psp = await import("./index.ts");
    bank = await import("../bank/index.ts");
    e = (await import("../../env.ts")).env();
    psp.setStripeClientFactory(({ apiKey }) => {
      gefragt.push(apiKey);
      const id = apiKey.includes("_test_") ? "txn_test" : "txn_live";
      return { accountId: async () => "acct_shop", balanceTransactions: async () => [zahlung(id)] } as unknown as StripeClient;
    });
  }, 60_000);

  beforeEach(() => {
    e.STRIPE_ALLOW_TEST_KEYS = true;
    gefragt.length = 0;
  });

  afterAll(async () => {
    e.STRIPE_ALLOW_TEST_KEYS = false;
    await sql?.end();
  });

  it("lehnt Testschlüssel ohne die Variable beim Prüfen und Speichern ab, ohne Stripe zu fragen", async () => {
    e.STRIPE_ALLOW_TEST_KEYS = false;
    for (const apiKey of [TEST, "sk_test_probeaaaaaaaa"]) {
      await expect(psp.zugangPruefen("stripe", { apiKey }, {})).rejects.toMatchObject({
        message: expect.stringContaining("nur Live-Umsätze"),
        felder: ["apiKey"],
      });
      await expect(verbinden(apiKey, "Probe")).rejects.toThrow("nur Live-Umsätze");
    }
    expect(gefragt).toEqual([]);
    expect(await sql`select id from psp_connections`).toHaveLength(0);
  });

  it("verbindet mit der Variable rk_test_ und sk_test_, sagt „Testdaten“ und legt trotz freiem Konto ein eigenes an", async () => {
    // Ein freies Stripe-Konto mit echten Umsätzen aus dem CSV-Export: „Automatisch“ nähme es für einen Live-Schlüssel
    await bank.createProviderAccount(actor, { name: "Echter Shop", provider: "stripe" });
    expect((await psp.zugangPruefen("stripe", { apiKey: LIVE }, {})).konto?.name).toBe("Echter Shop");

    for (const apiKey of [TEST, "sk_test_probeaaaaaaaa"]) {
      const pruefung = await psp.zugangPruefen("stripe", { apiKey }, {});
      expect(pruefung).toMatchObject({ accountId: "acct_shop:test", konto: null });
      expect(pruefung.hinweise.join(" ")).toContain("Testdaten");
      const { id } = await verbinden(apiKey, "Sandbox");
      const row = await zeile(id);
      expect(row.accountId).toBe("acct_shop:test");
      const uebersicht = await psp.verbindungenUebersicht();
      expect(uebersicht.verbindungen.find((v) => v.id === id)).toMatchObject({
        kontoName: "Sandbox",
        testdaten: true,
        hinweis: expect.stringContaining("Testdaten"),
      });
      expect(await psp.testkonten()).toEqual([row.bankAccountId]);
      await psp.entferneVerbindung(actor, id);
      // Ohne Abruf und ohne Verbindung ist das Konto leer und kein Testkonto mehr
      expect(await psp.testkonten()).toEqual([]);
    }
  });

  it("hält Livemodus und Testmodus desselben Stripe-Kontos in getrennten Konten", async () => {
    const { id: live } = await verbinden(LIVE, "Live");
    const { id: test } = await verbinden(TEST, "Test");
    for (const id of [live, test]) expect((await psp.abrufen(actor, id, HEUTE)).error).toBeNull();
    const [liveKonto, testKonto] = [(await zeile(live)).bankAccountId!, (await zeile(test)).bankAccountId!];
    expect(testKonto).not.toBe(liveKonto);
    expect(await sql`select bank_reference as ref, bank_account_id as konto from bank_transactions order by ref`).toEqual([
      { ref: "txn_live", konto: liveKonto },
      { ref: "txn_test", konto: testKonto },
    ]);
    expect(await sql`select external_account_id as id, bank_account_id as konto from import_sources order by id`).toEqual([
      { id: "acct_shop", konto: liveKonto },
      { id: "acct_shop:test", konto: testKonto },
    ]);
    expect(await psp.testkonten()).toEqual([testKonto]);
  });

  it("nimmt an einer Verbindung keinen Schlüssel des anderen Modus und ändert dabei nichts", async () => {
    const vorher = await sql`select name, account_id, key_hint, bank_account_id, ciphertext from psp_connections order by name`;
    for (const [name, apiKey] of [
      ["Live", "rk_test_wechselaaaaaa"],
      ["Test", "rk_live_wechselaaaaaa"],
    ] as const) {
      const [row] = await sql`select id from psp_connections where name = ${name}`;
      await expect(verbinden(apiKey, name, { id: row!.id })).rejects.toMatchObject({
        message: expect.stringContaining("eigene Verbindung"),
        felder: ["apiKey"],
      });
    }
    expect(await sql`select name, account_id, key_hint, bank_account_id, ciphertext from psp_connections order by name`).toEqual(vorher);
  });

  it("ruft ohne die Variable nicht mehr ab und behält die Kennzeichnung, auch nach dem Entfernen der Verbindung", async () => {
    const [row] = await sql`select id, bank_account_id as konto from psp_connections where name = 'Test'`;
    e.STRIPE_ALLOW_TEST_KEYS = false;
    const result = await psp.abrufen(actor, row!.id, HEUTE);
    expect(result).toMatchObject({ added: 0, error: expect.stringContaining("STRIPE_ALLOW_TEST_KEYS") });
    expect(gefragt).toEqual([]);
    expect(await psp.testkonten()).toEqual([row!.konto]);
    await psp.entferneVerbindung(actor, row!.id);
    expect(await psp.testkonten()).toEqual([row!.konto]);
  });

  it("gibt einem Live-Schlüssel kein Testkonto und einem Testschlüssel kein Konto mit echten Umsätzen, auch nicht gewählt", async () => {
    const [quelle] = await sql`select bank_account_id as konto from import_sources where external_account_id = 'acct_shop:test'`;
    const [live] = await sql`select id, bank_account_id as konto from psp_connections where name = 'Live'`;
    await psp.entferneVerbindung(actor, live!.id);
    await expect(verbinden(LIVE, "Live", { bankAccountId: quelle!.konto })).rejects.toMatchObject({ felder: ["bankAccountId"] });
    await expect(verbinden(TEST, "Test", { bankAccountId: live!.konto })).rejects.toMatchObject({ felder: ["bankAccountId"] });
  });

  it("nimmt für einen Testschlüssel kein Konto, in dem schon ein Umsatz oder ein Anfangsbestand ohne Quelle steht, aber ein leeres", async () => {
    psp.setStripeClientFactory(() => ({ accountId: async () => "acct_zweites" }) as unknown as StripeClient);
    const konto = (name: string) => bank.createProviderAccount(actor, { name, provider: "stripe" });
    const [ausDatei, mitBestand, leer] = [await konto("Aus Datei"), await konto("Mit Bestand"), await konto("Leer")];
    const csv = [
      "balance_transaction_id,created_utc,reporting_category,gross,fee,net,currency,description",
      "txn_datei,2026-10-05 10:00:00,charge,20.00,0.00,20.00,eur,Echte Zahlung",
    ].join("\n");
    expect((await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "balance-history.csv" }, ausDatei.id)).added).toBe(1);
    await sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, source, decided_by)
      values (${mitBestand.id}, '2026-01-01', 5000, 'set', 'eingabe', ${actor})`;
    const wahl = (bankAccountId: string) => verbinden("rk_test_zweitesaaaaaa", "Zweiter Test", { bankAccountId });
    await expect(wahl(ausDatei.id)).rejects.toMatchObject({ message: expect.stringContaining("Aus Datei"), felder: ["bankAccountId"] });
    await expect(wahl(mitBestand.id)).rejects.toMatchObject({ message: expect.stringContaining("Mit Bestand"), felder: ["bankAccountId"] });
    const { id } = await wahl(leer.id);
    expect((await zeile(id)).bankAccountId).toBe(leer.id);
    expect(await psp.testkonten()).toContain(leer.id);
  });
});
