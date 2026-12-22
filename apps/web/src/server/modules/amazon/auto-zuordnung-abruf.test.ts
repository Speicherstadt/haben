import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { amazonReport } from "../bank/test-amazon-report.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";
import { amazonApi } from "./test-amazon-api.ts";

/*
 * Nach dem Amazon-Abruf ordnet Haben einen eindeutigen Verkauf gleich seiner Rechnung zu, wenn es am Konto des
 * Marktplatzes eingeschaltet ist (#3714). SP-API und Report sind nachgebaut (test-amazon-api.ts, test-amazon-report.ts).
 */

const BESTELLUNG = "302-0000000-0000001";

describe.skipIf(!testDatabaseUrl)("Automatische Zuordnung nach dem Amazon-Abruf (Postgres)", () => {
  let amazon: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    // Das Laden der Module zählt nicht in das Zeitlimit des Tests
    amazon = await import("./index.ts");
    bank = await import("../bank/index.ts");
    await import("../rechnungen/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("bucht den Verkauf brutto auf die Rechnung mit seiner Bestellnummer, Gebühr und Auszahlung bleiben offen", async () => {
    const api = amazonApi();
    amazon.setAmazonSpClientFactory(api.factory);
    await testfirma(sql);
    const rechnung = await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG, netto: 10_000 });
    const konto = await bank.createProviderAccount(actor, { name: "Amazon.de", provider: "amazon", marketplace: "Amazon.de" });
    await bank.updateAccount(actor, { id: konto.id, name: konto.name, autoAllocationEnabled: true });
    await amazon.saveAmazonSpConnection(actor, { clientId: "amzn1.application-oa2-client.x1", clientSecret: "geheim", refreshToken: "Atzr|token" });
    api.stand.reports = [{ reportId: "R-1", bytes: amazonReport({ order: BESTELLUNG }), createdTime: "2026-11-16T00:00:00Z" }];
    expect((await amazon.amazonDatenabruf(actor)).uebernommen.map((u) => u.added)).toEqual([3]);
    expect(await sql`select amount, invoice_id from allocations`).toEqual([{ amount: 119_00, invoice_id: rechnung.id }]);
    expect((await bank.listTransactions(konto.id, "offen", "")).map((u) => u.type).sort()).toEqual(["Auszahlung", "Gebühr"]);
  });
});
