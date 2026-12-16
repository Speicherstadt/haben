import { strToU8, zipSync } from "fflate";
import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GooglePlayClient } from "@haben/import";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Abruf von Hand für einen Store, dessen Konto stillgelegt ist (#2899); der Bericht liegt nach dem letzten Tag */

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const serviceAccountJson = JSON.stringify({ type: "service_account", client_email: "haben@projekt.iam.gserviceaccount.com", private_key: rsa });
const csv = [
  "Description,Transaction Date,Transaction Time,Tax Type,Transaction Type,Refund Type,Product Title,Merchant Currency,Amount (Merchant Currency)",
  `GPA.1,"Sep 3, 2026",12:00:00 PM PDT,,Charge,,App,EUR,10.00`,
  `GPA.1,"Sep 3, 2026",12:00:00 PM PDT,,Google fee,,App,EUR,-1.50`,
].join("\n");
const google = new Map<string, Uint8Array>([["earnings/earnings_202609.zip", zipSync({ "earnings_202609.csv": strToU8(csv) })]]);
const googleClient: GooglePlayClient = {
  listEarnings: async () => [...google.keys()].map((name) => ({ name, month: `${name.slice(18, 22)}-${name.slice(22, 24)}`, size: 1 })),
  download: async (name) => google.get(name)!,
};

describe.skipIf(!testDatabaseUrl)("Store-Abruf von Hand bei stillgelegtem Konto (Postgres)", () => {
  let stores: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const NOW = new Date("2026-11-10T10:00:00Z");

  beforeAll(async () => {
    sql = await setupTestDb();
    stores = await import("./index.ts");
    bank = await import("../bank/index.ts");
    stores.setStoreClientFactories({ googleplay: () => googleClient, appstore: () => ({ financeDetail: async () => null }) });
    await stores.saveStoreConnection(actor, { store: "googleplay", bucket: "pubsite_prod_rev_1", serviceAccountJson, fetchFrom: "2026-09" });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("lehnt den Bericht ab, statt ihn gekürzt als übernommen zu zählen", async () => {
    const { id } = await bank.createProviderAccount(actor, { name: "Google Play", provider: "googleplay" });
    // Letzter Tag 31.08.2026; der Bericht 09/2026 bucht am 30.09.2026
    await bank.closeAccount(actor, { id, closedOn: "2026-08-31" });
    await expect(stores.syncStore(actor, "googleplay", NOW)).rejects.toThrow(/seit dem 31\.08\.2026 stillgelegt/);
    expect(await sql`select id from bank_transactions where bank_account_id = ${id}`).toHaveLength(0);
    expect(await sql`select id from invoices`).toHaveLength(0);
  });
});
