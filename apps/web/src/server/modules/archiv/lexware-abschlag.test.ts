import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { fetchFn, id, KEY, listItem, type Obj, open, paid, sales, state } from "./test-lexware-konto.ts";

/*
 * Abschlagsrechnungen aus Lexware Office in der Umsatzsteuer je Monat (#4638). Vor der Leistung vereinnahmtes Entgelt ist auch bei
 * Soll erst mit der Zahlung zu versteuern (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 4 UStG). Alle Daten erfunden.
 */
const tag = (date: string) => `${date}T00:00:00.000+01:00`;
const betraege = (net: number): Obj => ({
  totalPrice: { currency: "EUR", totalNetAmount: net, totalGrossAmount: net * 1.19, totalTaxAmount: net * 0.19 },
  taxAmounts: [{ taxRatePercentage: 19, taxAmount: net * 0.19, netAmount: net }],
});
const beleg = (n: number, type: string, status: string, date: string, net: number, payments: Obj | null, extra: Obj = {}) => {
  state.list.push(listItem(n, type, status, { voucherDate: tag(date) }));
  state.docs.set(id(n), sales(n, { voucherStatus: status, voucherDate: tag(date), ...betraege(net), ...extra }));
  if (payments) state.payments.set(id(n), payments);
};
const bezug = (n: number): Obj => ({ relatedVouchers: [{ id: id(n), voucherNumber: `B${n}`, voucherType: "downpaymentinvoice" }] });

describe.skipIf(!testDatabaseUrl)("Lexware Office: Abschlagsrechnungen in der Umsatzsteuer je Monat (#4638, Postgres)", () => {
  let lex: typeof import("./lexoffice.ts") & typeof import("./umzug-abgleich.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = { ...(await import("./lexoffice.ts")), ...(await import("./umzug-abgleich.ts")) };
    const { LexofficeClient } = await import("@haben/import");
    lex.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await sql`insert into company (id, name) values (1, 'Testfirma')`;

    // Der Probelauf aus dem Issue: 1.500 € Abschlag ohne Zahlung, 1.000 € Rechnung
    beleg(1, "downpaymentinvoice", "open", "2024-12-01", 1500, open(1785));
    beleg(2, "invoice", "open", "2024-12-05", 1000, open(1190));
    // Die Hälfte bezahlt, erst im Folgejahr
    beleg(3, "downpaymentinvoice", "open", "2024-12-10", 1000, { ...paid(595, "2025-01-15"), openAmount: 595, paymentStatus: "openRevenue" });
    // Ganz bezahlt und mit der Schlussrechnung über 3.000 € verrechnet
    beleg(4, "downpaymentinvoice", "paid", "2024-11-20", 1000, paid(1190, "2025-02-03"));
    beleg(5, "invoice", "open", "2025-03-20", 3000, open(2380), {
      closingInvoice: true,
      claimedGrossAmount: 2380,
      downPaymentDeductions: [
        { voucherType: "downpaymentinvoice", receivedGrossAmount: 1190, receivedNetAmount: 1000, receivedTaxAmount: 190, taxRatePercentage: 19 },
      ],
    });
    // Ohne Zahlung mit einer Gutschrift verrechnet
    beleg(6, "downpaymentinvoice", "paid", "2024-09-10", 700, paid(833, "2025-04-02", "partPaymentCreditNote"));
    beleg(7, "creditnote", "paidoff", "2025-04-02", 700, null, bezug(6));
    // Bezahlt, danach eine Gutschrift, die nicht verrechnet ist
    beleg(8, "downpaymentinvoice", "paid", "2024-08-10", 400, paid(476, "2024-08-20"));
    beleg(9, "creditnote", "open", "2025-05-05", 400, null, bezug(8));
    // Bezahlt, aber die API liefert keine Zahlungen dazu
    beleg(10, "downpaymentinvoice", "paid", "2024-06-10", 300, null);

    await lex.saveApiKey("test-user", KEY);
    await lex.startImport("test-user", { wait: true });
    expect((await lex.latestImport())!.progress).toMatchObject({ imported: 10, failed: [] });
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const vat = async (versteuerung: "ist" | "soll", kontenrahmen: "SKR03" | "SKR04") => {
    await sql`update company set versteuerung = ${versteuerung}, kontenrahmen = ${kontenrahmen}`;
    const { years } = await lex.reconciliation();
    return Object.fromEntries(years.flatMap((y) => y.vat.map((m) => [m.month, [m.kz81, m.tax81]])).sort());
  };

  it("Soll: Abschläge zählen mit der Zahlung, die Schlussrechnung nur mit dem Rest", async () => {
    expect(await vat("soll", "SKR03")).toEqual({
      "2024-06": [30_000, 5_700],
      "2024-08": [40_000, 7_600],
      "2024-12": [100_000, 19_000],
      "2025-01": [50_000, 9_500],
      "2025-02": [100_000, 19_000],
      "2025-03": [200_000, 38_000],
      "2025-05": [-40_000, -7_600],
    });
  });

  it("Ist: wie bisher nur die Zahlungen", async () => {
    expect(await vat("ist", "SKR04")).toEqual({
      "2024-08": [40_000, 7_600],
      "2025-01": [50_000, 9_500],
      "2025-02": [100_000, 19_000],
    });
  });
});
