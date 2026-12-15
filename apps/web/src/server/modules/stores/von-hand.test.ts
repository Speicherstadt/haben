import { strToU8, zipSync } from "fflate";
import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GooglePlayClient } from "@haben/import";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Umsätze von Hand (#2914) im Konto eines Stores, bevor der Store verbunden war: Der Bericht übernimmt nur Monate nach dem
 * letzten Eintrag, sonst stünde derselbe Monat zweimal da. Bericht nachgebaut wie in import.test.ts, erfundene Werte.
 */

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const serviceAccountJson = JSON.stringify({ type: "service_account", client_email: "haben@projekt.iam.gserviceaccount.com", private_key: rsa });

const monat = (name: string, tag: string) =>
  zipSync({
    [name]: strToU8(
      [
        "Description,Transaction Date,Transaction Time,Tax Type,Transaction Type,Refund Type,Product Title,Merchant Currency,Amount (Merchant Currency)",
        `GPA.1,"${tag}",12:00:00 PM PDT,,Charge,,App,EUR,10.00`,
      ].join("\n"),
    ),
  });

const berichte = new Map<string, Uint8Array>([
  ["earnings/earnings_202609.zip", monat("earnings_202609.csv", "Sep 3, 2026")],
  ["earnings/earnings_202610.zip", monat("earnings_202610.csv", "Oct 3, 2026")],
]);
const client: GooglePlayClient = {
  listEarnings: async () => [...berichte.keys()].map((name) => ({ name, month: `${name.slice(18, 22)}-${name.slice(22, 24)}`, size: 1 })),
  download: async (name) => berichte.get(name)!,
};

describe.skipIf(!testDatabaseUrl)("Store-Bericht nach Umsätzen von Hand (Postgres, #2914)", () => {
  let stores: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    stores = await import("./index.ts");
    bank = await import("../bank/index.ts");
    stores.setStoreClientFactories({ googleplay: () => client });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("übernimmt nur Monate nach dem letzten Eintrag; danach gibt es am Konto keinen Eintrag mehr", async () => {
    const konto = await bank.createProviderAccount(actor, { name: "Google Play", provider: "googleplay" });
    await bank.umsatzEintragen(actor, {
      id: crypto.randomUUID(),
      bankAccountId: konto.id,
      bookingDate: "2026-09-30",
      amount: 850,
      counterpartyName: "Google Payment Ireland",
      purpose: "Auszahlung September",
    });
    await stores.saveStoreConnection(actor, { store: "googleplay", bucket: "pubsite_prod_rev_1", serviceAccountJson, fetchFrom: "2026-09" });
    const zweimal = [await stores.syncStore(actor, "googleplay", new Date("2026-11-10T10:00:00Z"))];
    zweimal.push(await stores.syncStore(actor, "googleplay", new Date("2026-11-11T10:00:00Z")));
    expect(zweimal.map((r) => r.imported.added)).toEqual([1, 0]);
    expect(await sql`select booking_date::text as tag, amount from bank_transactions where bank_account_id = ${konto.id} order by booking_date`).toEqual([
      { tag: "2026-09-30", amount: 850 },
      { tag: "2026-10-31", amount: 1_000 },
    ]);
    await expect(
      bank.umsatzEintragen(actor, {
        id: crypto.randomUUID(),
        bankAccountId: konto.id,
        bookingDate: "2026-11-02",
        amount: 100,
        counterpartyName: "Google Payment Ireland",
        purpose: "Nachtrag",
      }),
    ).rejects.toThrow(/Berichten von Google Play/);
  });
});
