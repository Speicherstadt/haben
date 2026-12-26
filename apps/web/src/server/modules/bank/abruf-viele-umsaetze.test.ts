import { generateKeyPairSync } from "node:crypto";
import { EnableBankingClient } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

/*
 * Erster Abruf eines gut genutzten Kontos (#4115): mehr Umsätze, als eine einzige Anweisung aufnimmt (65.534 Werte, 13 je Umsatz
 * und 11 je Bewegung des Importvertrags). Dateien prüft import-viele-umsaetze.test.ts.
 */
const VIELE = 6000;

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const tag = (n: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const umsaetze = Array.from({ length: VIELE }, (_, i) => ({
  entry_reference: `ER-${i + 1}`,
  transaction_amount: { currency: "EUR", amount: `${(i % 90) + 1}.00` },
  credit_debit_indicator: "DBIT",
  status: "BOOK",
  booking_date: tag(-1 - (i % 6)),
  value_date: tag(-1 - (i % 6)),
  creditor: { name: `Laden ${i % 50}` },
  remittance_information: [`Einkauf ${i + 1}`],
}));

describe.skipIf(!testDatabaseUrl)("Abruf mit vielen Umsätzen über Enable Banking (Postgres, #4115)", () => {
  let sync: typeof import("./bank-sync.ts");
  let sql: postgres.Sql;

  const bankFetch = (async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/aspsps")
      return json({ aspsps: [{ name: "Beispielbank", country: "DE", maximum_consent_validity: 90 * 86400, psu_types: ["business"] }] });
    if (pathname === "/auth") return json({ url: "https://bank.example/login", authorization_id: "a1" });
    if (pathname === "/sessions")
      return json({
        session_id: "sess-1",
        access: { valid_until: `${tag(80)}T00:00:00Z` },
        accounts: [{ uid: "uid-1", account_id: { iban: "DE12500105170648489890" }, identification_hash: "hash-1", name: "Geschäftskonto", currency: "EUR" }],
      });
    if (pathname.endsWith("/balances")) return json({ balances: [] });
    return json({ transactions: umsaetze, continuation_key: null });
  }) as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: privateKey.replace(/\n/g, "\\n") });
    sync = await import("./bank-sync.ts");
    const zugang = await import("./eb-zugang.ts");
    zugang.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, fetch: bankFetch }));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("übernimmt beim ersten Abruf alle, der nächste erkennt sie wieder", async () => {
    await sync.startConnection("test-user", { aspspName: "Beispielbank", country: "DE", psuType: "business", fetchFrom: tag(-20) });
    const [wartet] = await sql`select state from bank_connections`;
    const erster = await sync.completeConnection("test-user", { state: wartet!.state, code: "code-1" });
    expect(erster).toMatchObject({ ok: true, message: expect.stringContaining(`Beispielbank verbunden, ${VIELE} neue Umsätze.`) });
    expect(await sql`select added, skipped from bank_imports`).toEqual([{ added: VIELE, skipped: 0 }]);
    const [stand] = await sql`select (select count(*) from bank_transactions)::int as umsaetze, count(distinct transaction_id)::int as bewegungen
      from import_movements m join bank_transactions t on t.id = m.transaction_id and t.bank_reference = m.source_event_id`;
    expect(stand).toEqual({ umsaetze: VIELE, bewegungen: VIELE });

    const zweiter = await sync.syncConnection("test-user", erster.connectionId);
    expect(zweiter).toMatchObject({ added: 0, error: null, accounts: [{ added: 0, skipped: VIELE }] });
    expect(await sql`select count(*)::int as n from bank_import_transactions`).toEqual([{ n: VIELE }]);
  }, 60_000);
});
