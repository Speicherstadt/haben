import { type FbInvoice, fbForArchive, mapFbInvoice } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { turnoverFixtures } from "../../../test-fixtures/gesamtumsatz.ts";

// Form wie fastbill.test.ts, Beträge erfunden
const RECHNUNG = {
  INVOICE_ID: "1",
  INVOICE_NUMBER: "R1",
  TYPE: "outgoing",
  STATE: "canceled",
  IS_CANCELED: "1",
  INVOICE_DATE: "2025-03-01",
  PAID_DATE: "0000-00-00 00:00:00",
  TOTAL: "119.00",
  VAT_TOTAL: "19.00",
  PAYMENTS: [],
} as FbInvoice;
const STORNO = {
  ...RECHNUNG,
  INVOICE_ID: "2",
  INVOICE_NUMBER: "G1",
  TYPE: "credit",
  STATE: "issued",
  IS_CANCELED: "0",
  TOTAL: "-119.00",
  VAT_TOTAL: "-19.00",
  REFERENCED_INVOICE_ID: "1",
} as FbInvoice;
const ZAHLUNG = { DATE: "10.03.2025", AMOUNT: "119.00", TYPE: "Bank" };

describe.skipIf(!testDatabaseUrl)("Gesamtumsatz: stornierte Rechnungen aus FastBill (Postgres)", () => {
  let sql: postgres.Sql;
  let read: typeof import("./gesamtumsatz.ts");
  let f: Awaited<ReturnType<typeof turnoverFixtures>>;
  beforeAll(async () => {
    sql = await setupTestDb();
    read = await import("./gesamtumsatz.ts");
  }, 30_000);
  beforeEach(async () => {
    f = await turnoverFixtures(sql);
  });
  afterAll(async () => {
    await sql?.end();
  });

  /** Archiviert die Belege wie der Umzug (fastbill.ts) */
  async function archive(invoices: FbInvoice[]) {
    const byId = new Map(invoices.map((i) => [String(i.INVOICE_ID), i]));
    for (const raw of invoices) {
      const credits = invoices.filter((c) => c.TYPE === "credit" && c.REFERENCED_INVOICE_ID === raw.INVOICE_ID);
      const { voucher, payment } = mapFbInvoice(raw, byId.get(String(raw.REFERENCED_INVOICE_ID)), credits);
      const { lexofficeId, type, number, date, status, net, tax, gross } = voucher;
      const archived = { source: "fastbill", lexoffice_id: lexofficeId, type, number, date, net, tax, gross, raw: JSON.stringify(fbForArchive(raw)) };
      await f.legacy(status, payment, archived);
    }
  }
  const unclear = async (year: number) => (await read.gesamtumsatzForYear(year)).items.map((i) => i.label).sort();

  it.each([2025, 2026, 2027])("lässt eine nie bezahlte, stornierte Rechnung und ihre Stornorechnung %i weg", async (year) => {
    await archive([RECHNUNG, STORNO]);
    expect(await read.gesamtumsatzForYear(year)).toMatchObject({ included: 0, complete: true, items: [] });
  });

  it.each<[string, FbInvoice[], string[]]>([
    ["mit Einzelzahlung", [{ ...RECHNUNG, PAYMENTS: [ZAHLUNG] }, STORNO], ["G1"]],
    ["mit Zahlung ohne lesbares Datum", [{ ...RECHNUNG, PAYMENTS: [{ ...ZAHLUNG, DATE: "" }] }, STORNO], ["G1", "R1"]],
    ["nur mit PAID_DATE", [{ ...RECHNUNG, PAID_DATE: "2025-03-10 00:00:00" }, STORNO], ["G1", "R1"]],
    ["nur mit STATE paid", [{ ...RECHNUNG, STATE: "paid" }, STORNO], ["G1", "R1"]],
    ["mit erstatteter Stornorechnung", [RECHNUNG, { ...STORNO, PAID_DATE: "2025-04-10 00:00:00" }], ["G1", "R1"]],
    ["ohne Stornorechnung", [RECHNUNG], ["R1"]],
  ])("hält ein Storno %s im Folgejahr ungeklärt", async (_, invoices, labels) => {
    await archive(invoices);
    expect(await unclear(2026)).toEqual(labels);
  });

  it("zeigt die Zahlung einer danach stornierten Rechnung im Jahr der Zahlung", async () => {
    await archive([{ ...RECHNUNG, PAYMENTS: [ZAHLUNG] }, STORNO]);
    expect((await read.gesamtumsatzForYear(2025)).items).toContainEqual(
      expect.objectContaining({ label: "R1", occurredOn: "2025-03-10", decision: "unknown" }),
    );
  });

  it("zählt Zahlungen einer Rechnung mit Teilstorno wie bisher", async () => {
    const teil = { ...STORNO, TOTAL: "-59.50", VAT_TOTAL: "-9.50" };
    await archive([{ ...RECHNUNG, PAYMENTS: [ZAHLUNG] }, teil]);
    expect((await read.gesamtumsatzForYear(2025)).items).toContainEqual(expect.objectContaining({ label: "R1", occurredOn: "2025-03-10" }));
    expect(await unclear(2026)).toEqual([]);
  });
});
