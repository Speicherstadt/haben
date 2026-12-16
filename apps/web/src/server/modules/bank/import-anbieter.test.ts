import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Export eines Zahlungsdienstleisters nur ins Konto dieses Dienstleisters: Ein Shopify-Export im PayPal-Konto (oder
 * umgekehrt) landete sonst still im falschen Verrechnungskonto. So passiert bei einer Probe mit echten Exporten, als im
 * Import noch das zuletzt angelegte Konto gewählt war.
 */

const SHOPIFY = [
  "Transaction Date,Type,Order,Card Brand,Card Source,Payout Status,Payout Date,Payout ID,Available On,Amount,Fee,Net,Checkout,Payment Method Name,Presentment Amount,Presentment Currency,Currency",
  "2026-10-01 09:00:00 +0200,charge,#1002,visa,online,paid,2026-10-02,98765,2026-10-02,29.90,0.82,29.08,c2,card,29.90,EUR,EUR",
].join("\n");

const PAYPAL = [
  `"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Gebühr","Netto","Transaktionscode","Rechnungsnummer"`,
  `"01.10.2026","10:00:00","CEST","Erika Muster","Website-Zahlung","Abgeschlossen","EUR","24,90","-1,02","23,88","1AB",""`,
].join("\n");

const ETSY = [
  `Date,Type,Title,Info,Currency,Amount,"Fees & Taxes",Net,"Tax Details"`,
  `"November 1, 2026",Sale,"Payment for Order #1",,EUR,€9.01,--,€9.01,--`,
].join("\n");

const datei = (text: string, filename: string) => ({ bytes: new TextEncoder().encode(text), filename });

describe.skipIf(!testDatabaseUrl)("Import: Export passt zum Zahlungsdienstleister des Kontos (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen) values (1, 'Testfirma', 'ist', 'SKR04')`;
  });

  const anzahl = async () => (await sql`select count(*)::int as n from bank_transactions`)[0]!.n as number;

  it("lehnt einen Shopify-Export im PayPal-Konto ab und umgekehrt, ohne etwas anzulegen", async () => {
    const paypal = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    const shopify = await bank.createProviderAccount(actor, { name: "Shopify Payments", provider: "shopify" });

    await expect(bank.importStatement(actor, datei(SHOPIFY, "shopify.csv"), paypal.id)).rejects.toThrow(
      "shopify.csv: Das ist ein Export von Shopify Payments, das Konto PayPal gehört zu PayPal. Wähle das Konto von Shopify Payments.",
    );
    await expect(bank.importStatement(actor, datei(PAYPAL, "paypal.csv"), shopify.id)).rejects.toThrow(/Export von PayPal.*Wähle das Konto von PayPal/);
    expect(await anzahl()).toBe(0);
    expect(await sql`select id from bank_imports`).toHaveLength(0);

    // Ins richtige Konto geht beides
    expect(await bank.importStatement(actor, datei(SHOPIFY, "shopify.csv"), shopify.id)).toMatchObject({ added: 3 });
    expect(await bank.importStatement(actor, datei(PAYPAL, "paypal.csv"), paypal.id)).toMatchObject({ added: 2 });
  }, 30_000);

  it("lehnt auch Etsy im Shopify-Konto ab; ein Konto „Anderer Zahlungsdienstleister“ nimmt jeden Export an", async () => {
    const shopify = await bank.createProviderAccount(actor, { name: "Shopify Payments", provider: "shopify" });
    const sonstige = await bank.createProviderAccount(actor, { name: "Mein Shop", provider: "sonstige" });
    await expect(bank.importStatement(actor, datei(ETSY, "etsy.csv"), shopify.id)).rejects.toThrow(/Export von Etsy Payments/);
    // Für „sonstige“ gibt es keinen eigenen Export; wer so ein Konto vor einem eigenen Anbieter angelegt hat, bleibt importfähig
    expect(await bank.importStatement(actor, datei(ETSY, "etsy.csv"), sonstige.id)).toMatchObject({ added: 1 });
  }, 30_000);

  it("meldet KontoWaehlenError bei falschem Anbieter, damit der Dialog nach dem Konto fragt", async () => {
    const paypal = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    await expect(bank.importStatement(actor, datei(SHOPIFY, "shopify.csv"), paypal.id)).rejects.toBeInstanceOf(bank.KontoWaehlenError);
  }, 30_000);
});
