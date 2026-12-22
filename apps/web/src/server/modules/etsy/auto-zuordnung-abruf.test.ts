import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EtsyClient, EtsyLedgerEntry } from "@haben/import";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";

/*
 * Nach dem Abruf des Etsy-Verlaufs ordnet Haben einen eindeutigen Verkauf gleich seiner Rechnung zu, wenn es am Konto
 * eingeschaltet ist (#3714). Der Etsy-Client ist nachgebaut wie in etsy.test.ts, Kennungen und Beträge sind erfunden.
 */

const BESTELLUNG = "1000000001";
const zeile = (eintrag: Partial<EtsyLedgerEntry>): EtsyLedgerEntry => ({
  entry_id: 1,
  amount: 59_500,
  currency: "EUR",
  ledger_type: "PAYMENT_GROSS",
  reference_type: "shop_payment",
  reference_id: "5000000001",
  created_timestamp: Math.floor(Date.parse("2026-10-06T10:00:00Z") / 1000),
  ...eintrag,
});

const client: EtsyClient = {
  ledger: async () => [zeile({}), zeile({ entry_id: 2, amount: -2380, ledger_type: "PAYMENT_PROCESSING_FEE", reference_type: "processing_fee" })],
  ordersFor: async () => new Map([["5000000001", BESTELLUNG]]),
  shop: async () => ({ shopId: "35160089", shopName: "Beispielshop" }),
  tokens: () => ({ accessToken: "gut", refreshToken: "erneuern", expiresAt: 4_000_000_000 }),
};

describe.skipIf(!testDatabaseUrl)("Automatische Zuordnung nach dem Etsy-Abruf (Postgres)", () => {
  let etsy: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    // Das Laden der Module zählt nicht in das Zeitlimit des Tests
    etsy = await import("./index.ts");
    bank = await import("../bank/index.ts");
    await import("../rechnungen/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("bucht den Verkauf brutto auf die Rechnung mit seiner Bestellnummer", async () => {
    etsy.setEtsyClientFactory(() => client);
    await testfirma(sql);
    const rechnung = await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    const konto = await bank.createProviderAccount(actor, { name: "Etsy", provider: "etsy" });
    await bank.updateAccount(actor, { id: konto.id, name: konto.name, autoAllocationEnabled: true });
    await etsy.saveEtsyConnection(actor, { keystring: "abc", sharedSecret: "geheim", fetchFrom: "2026-10", sammelzeilen: false });
    await etsy.storeEtsySecret(
      actor,
      { sharedSecret: "geheim", accessToken: "gut", refreshToken: "erneuern", expiresAt: 4_000_000_000 },
      { shopId: "35160089", shopName: "Beispielshop" },
    );
    const ergebnis = await etsy.syncEtsy(actor, new Date("2026-10-07T10:00:00Z"));
    expect(ergebnis.error).toBeNull();
    expect(ergebnis.added).toBeGreaterThan(0);
    expect(await sql`select amount, invoice_id from allocations`).toEqual([{ amount: 595_00, invoice_id: rechnung.id }]);
  });
});
