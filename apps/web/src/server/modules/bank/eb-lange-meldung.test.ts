import { EnableBankingApiError, type EnableBankingClient } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Den Text wählt die Gegenstelle. An der Verbindung und im Änderungsprotokoll bleibt er stehen, dort gilt er wie im Abrufprotokoll */
const ACTOR = "test-user";
const IBAN = "DE12500105170648489890";
const TEXT = `Authorization: Bearer eyJhbGciOiJSUzI1NiJ9.GEHEIM ${"x".repeat(50_000)}`;

describe.skipIf(!testDatabaseUrl)("Lange Meldung an einer Verbindung über Enable Banking (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: "unbenutzt" });
    bank = await import("./index.ts");
    const scheitert = async () => {
      throw new EnableBankingApiError(TEXT, 500, "/transactions");
    };
    bank.setEnableBankingClientFactory(() => ({ transactions: scheitert }) as unknown as EnableBankingClient);
  }, 60_000);

  beforeEach(async () => {
    await leeren(sql)`truncate bank_connections, bank_accounts cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  async function gespeichert() {
    const [verbindung] = await sql<{ last_error: string }[]>`select last_error from bank_connections`;
    const [protokoll] = await sql<{ n: number }[]>`select count(*)::int as n from audit_log where new_value::text like '%GEHEIM%'`;
    return { meldung: verbindung!.last_error, imProtokoll: protokoll!.n };
  }

  it("kürzt sie nach einem gescheiterten Abruf und entfernt Zugangsdaten", async () => {
    const { encrypt } = await import("../../crypto.ts");
    const { id: bankAccountId } = await bank.createAccount(ACTOR, { name: "Geschäftskonto", iban: IBAN, purpose: "geschaeft" });
    const accounts = [{ uid: "a", iban: IBAN, name: "Geschäftskonto", bankAccountId, syncedTo: null, identificationHash: "hash-a" }];
    const [row] = await sql<{ id: string }[]>`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts)
      values ('Testbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung"))}, ${JSON.stringify(accounts)}::jsonb) returning id`;
    await bank.syncConnection(ACTOR, row!.id);
    const { meldung, imProtokoll } = await gespeichert();
    expect(meldung).toMatch(/^Abruf fehlgeschlagen: Authorization: \[entfernt\] x+…$/);
    expect(meldung).toHaveLength(4000);
    expect(imProtokoll).toBe(0);
  });

  it("kürzt sie nach einer gescheiterten Freigabe und entfernt Zugangsdaten", async () => {
    await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, state) values ('Testbank', 'DE', 'business', 'wartet', 'state-1')`;
    await bank.completeConnection(ACTOR, { state: "state-1", error: "server_error", errorDescription: TEXT });
    const { meldung, imProtokoll } = await gespeichert();
    expect(meldung).toMatch(/^Authorization: \[entfernt\] x+…$/);
    expect(meldung).toHaveLength(4000);
    expect(imProtokoll).toBe(0);
  });
});
