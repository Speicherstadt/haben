import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LegacyPayment } from "../../db/schema.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { creditedInvoices } from "./lexware-verrechnung.ts";

/*
 * Mit einer Gutschrift verrechnete Rechnungen aus Lexware Office (#4519). Nach https://developers.lexware.io/docs/ (Payments
 * Endpoint) trägt die Rechnung die Verrechnung als partPaymentCreditNote, die Gutschrift dazu antwortet mit „an error code“;
 * hier 404, der Status ist nicht dokumentiert. Je Rechnung gibt es höchstens eine bezogene Gutschrift, und sie mindert den offenen
 * Betrag sofort (Credit Notes Endpoint). Alle Daten erfunden.
 */
type Obj = Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

const sales = (id: string, net: number, date: string): Obj => ({
  id,
  voucherNumber: id,
  voucherDate: `${date}T00:00:00.000+01:00`,
  address: { name: "Muster GmbH" },
  totalPrice: { currency: "EUR", totalNetAmount: net, totalGrossAmount: net * 1.19, totalTaxAmount: net * 0.19 },
  taxAmounts: [{ taxRatePercentage: 19, taxAmount: net * 0.19, netAmount: net }],
  taxConditions: { taxType: "net" },
});
/** Gutschrift zu einer Rechnung */
const credit = (id: string, invoice: string, net: number): Obj => ({
  ...sales(id, net, "2024-04-02"),
  relatedVouchers: [{ id: invoice, voucherNumber: invoice, voucherType: "invoice" }],
});
const paid = (...items: [type: string, date: string, amount: number][]): Obj => ({
  openAmount: 0,
  currency: "EUR",
  paymentStatus: "balanced",
  voucherStatus: "paid",
  paymentItems: items.map(([paymentItemType, date, amount]) => ({ paymentItemType, postingDate: `${date}T00:00:00.000+02:00`, amount, currency: "EUR" })),
});

// RE-1 ganz verrechnet; RE-2 mit 500 € netto verrechnet, 500 € netto im Mai bezahlt; RE-3 zu 1.000 € mit 19 % und 1.000 € mit 7 %,
// der ganze Teil mit 7 % verrechnet, der Rest im Juni bezahlt
const LIST = [
  { id: "RE-1", voucherType: "invoice", voucherStatus: "paid" },
  { id: "GS-1", voucherType: "creditnote", voucherStatus: "paidoff" },
  { id: "RE-2", voucherType: "invoice", voucherStatus: "paid" },
  { id: "GS-2", voucherType: "creditnote", voucherStatus: "paidoff" },
  { id: "RE-3", voucherType: "invoice", voucherStatus: "paid" },
  { id: "GS-3", voucherType: "creditnote", voucherStatus: "paidoff" },
];
const DOCS: Record<string, Obj> = {
  "RE-1": sales("RE-1", 1000, "2024-03-10"),
  "GS-1": credit("GS-1", "RE-1", 1000),
  "RE-2": sales("RE-2", 1000, "2024-03-10"),
  "GS-2": credit("GS-2", "RE-2", 500),
  "RE-3": {
    ...sales("RE-3", 1000, "2024-03-10"),
    totalPrice: { currency: "EUR", totalNetAmount: 2000, totalGrossAmount: 2260, totalTaxAmount: 260 },
    taxAmounts: [
      { taxRatePercentage: 19, taxAmount: 190, netAmount: 1000 },
      { taxRatePercentage: 7, taxAmount: 70, netAmount: 1000 },
    ],
  },
  "GS-3": {
    ...credit("GS-3", "RE-3", 1000),
    totalPrice: { currency: "EUR", totalNetAmount: 1000, totalGrossAmount: 1070, totalTaxAmount: 70 },
    taxAmounts: [{ taxRatePercentage: 7, taxAmount: 70, netAmount: 1000 }],
  },
};
const PAYMENTS: Record<string, Obj> = {
  "RE-1": paid(["partPaymentCreditNote", "2024-04-02", 1190]),
  "RE-2": paid(["partPaymentCreditNote", "2024-04-02", 595], ["partPaymentFinancialTransaction", "2024-05-06", 595]),
  "RE-3": paid(["partPaymentCreditNote", "2024-04-02", 1070], ["partPaymentFinancialTransaction", "2024-06-03", 1190]),
};

const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const path = url.pathname.replace(/^\/v1/, "");
  const id = path.split("/").find((part) => part in DOCS) ?? "";
  if (path === "/profile") return json({ organizationId: "o", companyName: "Testfirma" });
  if (path === "/posting-categories") return json([]);
  if (path === "/voucherlist") return json({ content: url.searchParams.get("archived") === "false" ? LIST : [], last: true });
  if (path === "/articles" || path === "/contacts" || path === "/recurring-templates") return json({ content: [], last: true });
  if (path.startsWith("/payments/")) return PAYMENTS[id] ? json(PAYMENTS[id]) : json({ message: "not found" }, 404);
  if (path.endsWith("/file"))
    return new Headers(init?.headers).get("accept")?.includes("xml") ? json({}, 406) : new Response(PDF, { headers: { "content-type": "application/pdf" } });
  return DOCS[id] ? json(DOCS[id]) : json({ message: "not found" }, 404);
}) as typeof fetch;

describe.skipIf(!testDatabaseUrl)("Lexware Office: mit Gutschrift verrechnete Rechnungen (Postgres)", () => {
  let lex: typeof import("./lexoffice.ts") & typeof import("./umzug-abgleich.ts") & typeof import("./umzug-umsatzsteuer.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = { ...(await import("./lexoffice.ts")), ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-umsatzsteuer.ts")) };
    const { LexofficeClient } = await import("@haben/import");
    lex.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await sql`insert into company (id, name, versteuerung) values (1, 'Testfirma', 'ist')`;
    await lex.saveApiKey("test-user", "schluessel-1234567890-abcdefghij");
    await lex.startImport("test-user", { wait: true });
    expect((await lex.latestImport())!.progress).toMatchObject({ imported: 6, failed: [] });
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const vat = async (versteuerung: "ist" | "soll") => {
    await sql`update company set versteuerung = ${versteuerung}`;
    const year = (await lex.reconciliation()).years.find((y) => y.year === 2024)!;
    return Object.fromEntries(year.vat.map((m) => [m.month, [m.kz81, m.tax81, m.kz86, m.tax86]]));
  };

  it("Ist: nur der bezahlte Teil zählt, im Monat der Zahlung und mit den Steuersätzen, die nach der Gutschrift bleiben", async () => {
    expect(await vat("ist")).toEqual({ "2024-05": [50_000, 9_500, 0, 0], "2024-06": [100_000, 19_000, 0, 0] });
  });

  it("Soll: Rechnungen und Gutschriften zählen nach Belegdatum", async () => {
    expect(await vat("soll")).toEqual({ "2024-03": [300_000, 57_000, 100_000, 7_000], "2024-04": [-150_000, -28_500, -100_000, -7_000] });
  });

  it("Belegliste zu einem Monat nennt Rechnungen mit Zahlung, nicht mit Verrechnung", async () => {
    const numbers = async (period: string) =>
      (await lex.legacyVouchersForPeriod({ period, direction: "einnahme", search: "", withPayments: true, limit: 50 })).vouchers.map((v) => v.number);
    expect(await numbers("2024-04")).toEqual(["GS-1", "GS-2", "GS-3"]);
    expect(await numbers("2024-05")).toEqual(["RE-2"]);
  });
});

describe("creditedInvoices", () => {
  const amounts = (gross: number) => ({ net: gross, tax: 0, gross, taxes: [{ rate: 700, net: gross, tax: gross / 10 }] });
  const invoice = (offset: number) => ({
    ...amounts(10_000),
    source: "lexoffice" as const,
    lexofficeId: "RE",
    relatedVouchers: null,
    payment: { openAmount: 0, items: [{ type: "partPaymentCreditNote", date: "2024-04-02", amount: offset }] } as unknown as LegacyPayment,
  });
  const note = { ...amounts(-4_000), source: "lexoffice" as const, lexofficeId: "GS", payment: null, relatedVouchers: [{ id: "RE", voucherType: "invoice" }] };

  it("ordnet die Gutschrift nur zu, wenn die Rechnung genau mit ihrem Betrag verrechnet ist", () => {
    expect(creditedInvoices([invoice(4_000), note]).get("RE")).toEqual({ date: "2024-04-02", shares: [{ rate: 700, base: 4_000, tax: 400 }] });
    expect(creditedInvoices([invoice(5_000), note]).size).toBe(0);
    expect(creditedInvoices([invoice(4_000), { ...note, relatedVouchers: [] }]).size).toBe(0);
  });
});
