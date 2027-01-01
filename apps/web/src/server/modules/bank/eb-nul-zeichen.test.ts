import { EnableBankingClient } from "@haben/import";
import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const ACTOR = "test-user";
const HEUTE = "2026-10-20";
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const umsatz = (ref: string, amount: string, name: string) => ({
  entry_reference: ref,
  status: "BOOK",
  transaction_amount: { currency: "EUR", amount },
  credit_debit_indicator: "DBIT",
  booking_date: "2026-10-19",
  creditor: { name },
  remittance_information: ["Einkauf"],
});

/** PostgreSQL nimmt in Texten kein NUL-Zeichen an: Eines im Namen eines Händlers hielt sonst jeden Abruf des Kontos auf */
describe.skipIf(!testDatabaseUrl)("Abruf über Enable Banking mit NUL-Zeichen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: "unbenutzt" });
    bank = await import("./index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  // Mit Kennung der Bank läuft das Konto über den Importvertrag, ohne sie über den bisherigen Weg
  it.each([
    ["hash-a", "DE12500105170648489890"],
    [null, "DE02120300000000202051"],
  ])("speichert alle Umsätze des Kontos, Kennung der Bank: %s", async (identificationHash, iban) => {
    const umsaetze = [umsatz("r1", "3.00", "Bäckerei"), umsatz("r\u00002", "4.00", "Kiosk\u0000")];
    const antworten = (async (url: string) =>
      url.includes("/transactions")
        ? Response.json({ transactions: umsaetze })
        : url.endsWith("/details")
          ? Response.json({ message: "unbekannt" }, { status: 404 })
          : Response.json({ balances: [] })) as unknown as typeof fetch;
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, privateKey, fetch: antworten }));
    const konto = await bank.createAccount(ACTOR, { name: "Konto", iban, purpose: "geschaeft" });
    const { encrypt } = await import("../../crypto.ts");
    const accounts = [{ uid: "a", iban, name: "Konto", bankAccountId: konto.id, syncedTo: null, identificationHash }];
    const [verbindung] = await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts, valid_until)
      values ('Testbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung"))}, ${JSON.stringify(accounts)}::jsonb, '2099-12-31') returning id`;

    expect(await bank.syncConnection(ACTOR, verbindung!.id, HEUTE)).toMatchObject({ error: null, added: 2 });
    const gespeichert =
      await sql`select counterparty_name as name, bank_reference as referenz from bank_transactions where bank_account_id = ${konto.id} order by amount desc`;
    expect(gespeichert.map((r) => [r.name, r.referenz])).toEqual([
      ["Bäckerei", "r1"],
      ["Kiosk", "r2"],
    ]);
  });
});
