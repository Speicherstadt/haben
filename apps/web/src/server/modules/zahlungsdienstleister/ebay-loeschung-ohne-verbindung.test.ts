import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Ohne zugeordnete Verbindung darf keine Anfrage verraten, dass URL und Prüf-Token gesetzt sind.
describe.skipIf(!testDatabaseUrl)("eBay-Empfang ohne zugeordnete Verbindung (Postgres)", () => {
  let sql: postgres.Sql;
  let modul: typeof import("./ebay-loeschung.ts");
  const url = "https://meldungen.example/api/eingang/ebay-kontoloeschung";
  const key = async () => "";

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { EBAY_DELETION_URL: url, EBAY_DELETION_TOKEN: "t".repeat(32) });
    delete process.env.EBAY_DELETION_CONNECTION_ID;
    delete process.env.EBAY_DELETION_SETUP;
    modul = await import("./ebay-loeschung.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("antwortet auf gültige und ungültige Anfragen gleich mit 404", async () => {
    const anfragen = [
      new Request(url + "?challenge_code=abc"),
      new Request(url),
      new Request(url, { method: "PUT" }),
      new Request(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" }),
      new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }),
      new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-ebay-signature": "abc" }, body: "{}" }),
    ];
    const status = await Promise.all(anfragen.map(async (anfrage) => (await modul.empfangeEbayLoeschung(anfrage, key)).status));
    expect(status).toEqual([404, 404, 404, 404, 404, 404]);
  });
});
