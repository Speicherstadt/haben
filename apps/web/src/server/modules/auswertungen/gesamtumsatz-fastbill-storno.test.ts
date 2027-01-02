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

  /** Archiviert die Belege wie der Umzug (fastbill.ts); `listed` ist, was FastBill bei diesem Abruf insgesamt nennt */
  async function archive(invoices: FbInvoice[], listed = invoices) {
    const byId = new Map(listed.map((i) => [String(i.INVOICE_ID), i]));
    for (const raw of invoices) {
      const credits = listed.filter((c) => c.TYPE === "credit" && c.REFERENCED_INVOICE_ID === raw.INVOICE_ID);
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

  it("lässt das Paar auch weg, wenn FastBill PAYMENTS als null liefert", async () => {
    await archive([
      { ...RECHNUNG, PAYMENTS: null },
      { ...STORNO, PAYMENTS: null },
    ]);
    expect(await unclear(2026)).toEqual([]);
  });

  it.each<[string, FbInvoice[], string[]]>([
    ["mit Einzelzahlung", [{ ...RECHNUNG, PAYMENTS: [ZAHLUNG] }, STORNO], ["G1"]],
    ["mit Zahlung ohne lesbares Datum", [{ ...RECHNUNG, PAYMENTS: [{ ...ZAHLUNG, DATE: "" }] }, STORNO], ["G1", "R1"]],
    ["nur mit PAID_DATE", [{ ...RECHNUNG, PAID_DATE: "2025-03-10 00:00:00" }, STORNO], ["G1", "R1"]],
    ["nur mit STATE paid", [{ ...RECHNUNG, STATE: "paid" }, STORNO], ["G1", "R1"]],
    ["nur mit STATE PAID in Großschreibung", [{ ...RECHNUNG, STATE: "PAID" }, STORNO], ["G1", "R1"]],
    ["mit erstatteter Stornorechnung", [RECHNUNG, { ...STORNO, PAID_DATE: "2025-04-10 00:00:00" }], ["G1", "R1"]],
    ["ohne Stornorechnung", [RECHNUNG], ["R1"]],
  ])("hält ein Storno %s im Folgejahr ungeklärt", async (_, invoices, labels) => {
    await archive(invoices);
    expect(await unclear(2026)).toEqual(labels);
  });

  it("hält eine Stornorechnung ungeklärt, wenn die Rechnung vor Zahlung und Storno archiviert wurde", async () => {
    await archive([{ ...RECHNUNG, STATE: "unpaid", IS_CANCELED: "0" }]);
    // Ein späterer Abruf überspringt die bekannte Rechnung: Die Archivkopie weiß nichts von der Zahlung
    await archive([STORNO], [{ ...RECHNUNG, PAYMENTS: [ZAHLUNG] }, STORNO]);
    expect(await unclear(2026)).toEqual(["G1"]);
  });

  it("hält zwei stornierte Rechnungen nicht für ein Paar, nur weil eine auf die Nummer der anderen verweist", async () => {
    // REFERENCED_INVOICE_ID nennt bei einer Rechnung aus einem Angebot das Angebot
    await archive([RECHNUNG, { ...RECHNUNG, INVOICE_ID: "3", INVOICE_NUMBER: "R3", REFERENCED_INVOICE_ID: "1" }]);
    expect(await unclear(2026)).toEqual(["R1", "R3"]);
  });

  // Eine selbst stornierte Gutschrift gilt auch ohne vollen Betrag als storniert (mapFbInvoice)
  const teilgutschrift = { ...STORNO, INVOICE_ID: "3", INVOICE_NUMBER: "G2", STATE: "canceled", IS_CANCELED: "1", TOTAL: "-50.00", VAT_TOTAL: "-7.98" };
  const zweite = { ...STORNO, INVOICE_ID: "3", INVOICE_NUMBER: "G2" };
  const erstattet = { ...STORNO, PAID_DATE: "2025-04-10 00:00:00" };
  it.each<[string, FbInvoice[], string[]]>([
    ["eine erstattete volle und eine stornierte Teilgutschrift", [RECHNUNG, erstattet, teilgutschrift], ["G1", "G2", "R1"]],
    ["erst eine unbezahlte, dann eine erstattete volle Gutschrift", [RECHNUNG, zweite, erstattet], ["G1", "G2", "R1"]],
    ["erst eine erstattete, dann eine unbezahlte volle Gutschrift", [RECHNUNG, erstattet, zweite], ["G1", "G2", "R1"]],
  ])("hält eine Rechnung ungeklärt, auf die %s verweisen", async (_, invoices, labels) => {
    await archive(invoices);
    expect(await unclear(2026)).toEqual(labels);
  });

  it("hält das Paar ungeklärt, wenn daneben eine erstattete, nicht stornierte Teilgutschrift steht", async () => {
    await archive([RECHNUNG, STORNO, { ...teilgutschrift, STATE: "issued", IS_CANCELED: "0", PAID_DATE: "2025-04-10 00:00:00" }]);
    // Die Teilgutschrift selbst zählt schon 2025
    expect(await unclear(2026)).toEqual(["G1", "R1"]);
  });

  it("lässt das Paar weg, auch wenn eine andere Rechnung auf dieselbe Nummer verweist", async () => {
    // REFERENCED_INVOICE_ID nennt bei einer Rechnung aus einem Angebot das Angebot
    await archive([RECHNUNG, { ...RECHNUNG, INVOICE_ID: "3", STATE: "unpaid", IS_CANCELED: "0", REFERENCED_INVOICE_ID: "1" }, STORNO]);
    expect(await unclear(2026)).toEqual([]);
  });

  it("paart nur, was sich im Betrag genau aufhebt", async () => {
    // Die volle Gutschrift nennt FastBill, sie ist aber nicht archiviert
    await archive([RECHNUNG, teilgutschrift], [RECHNUNG, STORNO, teilgutschrift]);
    expect(await unclear(2026)).toEqual(["G2", "R1"]);
  });

  it("paart eine Gutschrift nicht mit einer anderen Gutschrift", async () => {
    const gutschrift = { ...RECHNUNG, TYPE: "credit", INVOICE_NUMBER: "G0", TOTAL: "-119.00", VAT_TOTAL: "-19.00" };
    await archive([gutschrift, { ...STORNO, STATE: "canceled", IS_CANCELED: "1" }]);
    expect(await unclear(2026)).toEqual(["G0", "G1"]);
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
