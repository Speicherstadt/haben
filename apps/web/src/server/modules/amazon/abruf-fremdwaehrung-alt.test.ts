import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { amazonApi } from "./test-amazon-api.ts";

/*
 * Ein Report in GBP, den der Abruf vor #2565 als Fremdwährung abgelegt hat, gilt nicht als abgeschlossen: Der nächste Abruf
 * übernimmt ihn (Teilindex amazon_settlement_reports_abgeschlossen, amazon-protokoll.ts).
 */

const datei = readFileSync(new URL("../../../../../../packages/import/test-fixtures/amazon-settlement-uk.txt", import.meta.url), "utf8");

describe.skipIf(!testDatabaseUrl)("Alte Fremdwährungs-Einträge im Protokoll (Postgres)", () => {
  let amazon: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const api = amazonApi();

  beforeAll(async () => {
    sql = await setupTestDb();
    amazon = await import("./index.ts");
    bank = await import("../bank/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    amazon.setAmazonSpClientFactory(api.factory);
    await amazon.saveAmazonSpConnection(actor, { clientId: "amzn1.application-oa2-client.x1", clientSecret: "geheim", refreshToken: "Atzr|token" });
    await bank.createProviderAccount(actor, { name: "Amazon UK", provider: "amazon", marketplace: "Amazon.co.uk" });
    await stammdaten.storeExchangeRates(actor, [{ currency: "GBP", month: "2026-11", rate: "0.8650" }], "manuell");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("holt einen früher als Fremdwährung abgelegten GBP-Report nach, ein USD-Report bleibt abgeschlossen", async () => {
    await sql`insert into amazon_settlement_reports (report_id, settlement_id, marketplace, currency, ergebnis, quelle) values
      ('R-ALT', '10000000001', 'Amazon.co.uk', 'GBP', 'fremdwaehrung', 'api'),
      ('R-USD', '10000000002', 'Amazon.com', 'USD', 'fremdwaehrung', 'api')`;
    api.stand.reports = [
      { reportId: "R-ALT", bytes: new TextEncoder().encode(datei), createdTime: "2026-11-30T00:00:00Z", dataStartTime: "2026-11-15T21:09:32+00:00" },
      { reportId: "R-USD", bytes: new TextEncoder().encode(datei.replaceAll("GBP", "USD")), createdTime: "2026-11-30T00:00:00Z" },
    ];
    const e = await amazon.amazonDatenabruf(actor);
    expect(e.uebernommen.map((u) => u.settlementId)).toEqual(["10000000001"]);
    expect(e.schonAbgerufen).toBe(1);
    expect(api.stand.downloads).toEqual(["R-ALT"]);
  });
});
