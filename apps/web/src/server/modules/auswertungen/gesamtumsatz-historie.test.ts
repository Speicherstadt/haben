import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { turnoverFixtures } from "../../../test-fixtures/gesamtumsatz.ts";

describe.skipIf(!testDatabaseUrl)("Gesamtumsatz: historische Zahlungsquellen (Postgres)", () => {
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

  async function knownLegacy(amount = 11_900, date = "2026-05-05") {
    const v = await f.legacy("paid", { status: "balanced", openAmount: 0, paidDate: date, items: [] });
    await sql`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, date, amount, raw)
      values (${v.id}, ${v.importId}, 'import', ${crypto.randomUUID()}, ${date}, ${amount}, '{}')`;
    return v;
  }
  it("liest belegte Einzelzahlung netto am Zahlungstag", async () => {
    await knownLegacy();
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 10_000, complete: true });
  });
  it("erhält das tatsächliche negative Vorzeichen einer belegten historischen Erstattung", async () => {
    const v = await f.legacy(
      "paid",
      { status: "balanced", openAmount: 0, paidDate: "2026-05-05", items: [] },
      {
        type: "creditnote",
        net: -10_000,
        tax: -1_900,
        gross: -11_900,
        taxes: JSON.stringify([{ rate: 1900, net: -10_000, tax: -1_900 }]),
      },
    );
    await sql`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, date, amount, raw)
      values (${v.id}, ${v.importId}, 'import', ${crypto.randomUUID()}, '2026-05-05', -11900, '{}')`;
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: -10_000, complete: true });
  });
  it("liest einen nachgewiesenen unbezahlten sevDesk-Stornopaarstatus nicht als Zahlung", async () => {
    const payment = { status: "balanced", openAmount: 0, paidDate: null, items: [] };
    await f.legacy("paid", payment, {
      source: "sevdesk",
      lexoffice_id: "invoice/901",
      raw: JSON.stringify({ paidAmount: "0", payDate: "", taxRule: { id: "1" } }),
    });
    await f.legacy("paid", payment, {
      source: "sevdesk",
      lexoffice_id: "invoice/902",
      type: "creditnote",
      net: -10_000,
      tax: -1_900,
      gross: -11_900,
      taxes: JSON.stringify([{ rate: 1900, net: -10_000, tax: -1_900 }]),
      raw: JSON.stringify({ paidAmount: "0", payDate: "", invoiceType: "SR", origin: { id: "901", objectName: "Invoice" }, taxRule: { id: "1" } }),
    });
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: true, items: [] });
  });
  it("ordnet sevDesk-Steuerregeln nach § 19 Abs. 2 UStG ein: 5 im Inland, 17, 21 und noteu im Ausland, OSS ungeklärt", async () => {
    const { takenOverClassifications } = await import("./gesamtumsatz-altbestand.ts");
    const { db } = await import("../../db/index.ts");
    const raws = {
      r5: { taxRule: { id: "5" } },
      r17: { taxRule: { id: "17" } },
      r21: { taxRule: { id: "21" } },
      noteu: { taxType: "noteu" },
      oss: { taxRule: { id: "18" } },
    };
    const ids: Record<string, string> = {};
    for (const [key, raw] of Object.entries(raws))
      ids[key] = (await f.legacy("open", null, { source: "sevdesk", lexoffice_id: `invoice/${key}`, raw: JSON.stringify(raw) })).id;
    const result = await takenOverClassifications(Object.values(ids), db);
    expect(Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, result.get(id)]))).toEqual({
      r5: { kind: "domestic" },
      r17: { kind: "foreign", confirmed: false },
      r21: { kind: "foreign", confirmed: false },
      noteu: { kind: "foreign", confirmed: false },
      oss: null,
    });
  });
  it("addiert zu einer Archivzahlung keinen zweiten Zufluss aus dem unverbundenen DATEV-Originalstapel", async () => {
    await knownLegacy();
    const [file] = await sql`insert into archive_files (kind, year, filename, sha256, mime_type, size)
      values ('datev', 2026, 'Buchungsstapel.csv', ${crypto.randomUUID()}, 'text/csv', 1) returning id`;
    await sql`insert into datev_bookings (file_id, row, date, amount, side, account, contra_account, raw)
      values (${file!.id}, 1, '2026-05-05', 11900, 'S', '1200', '1400', '{}')`;
    const result = await read.gesamtumsatzForYear(2026);
    expect(result).toMatchObject({ included: 10_000, complete: false });
    expect(result.items).toContainEqual(expect.objectContaining({ source: "journal", net: null, occurredOn: null, decision: "unknown" }));
  });
  it("rechnet gemischte Zahlung/Rückbuchung des Altbestands nicht durch abs zu einem Zufluss um", async () => {
    const v = await knownLegacy(11_900);
    await sql`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, date, amount, raw)
      values (${v.id}, ${v.importId}, 'import', ${crypto.randomUUID()}, '2026-06-05', -2380, '{}')`;
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  it("zählt Altzahlungen vor Übernahme und native spätere Zahlung genau einmal", async () => {
    const v = await knownLegacy(5_950, "2026-03-05");
    await sql`insert into legacy_voucher_payments (voucher_id, import_id, source, external_id, date, amount, raw)
      values (${v.id}, ${v.importId}, 'import', ${crypto.randomUUID()}, '2026-05-05', 5950, '{}')`;
    const invoice = await f.invoice();
    await sql`update invoices set lexoffice_voucher_id = ${v.id} where id = ${invoice}`;
    await f.journal("invoice", invoice, undefined, "2026-04-01");
    await f.allocate(await f.transaction(5_950, "2026-05-05"), invoice, 5_950);
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 10_000, complete: true });
  });
  it("zeigt unvollständige eingebettete Lexoffice-Historie trotz bekanntem letzten Datum ungeklärt", async () => {
    await f.legacy(
      "paid",
      { status: "balanced", openAmount: 0, paidDate: "2026-05-05", items: [{ type: "partPaymentFinancialTransaction", date: "2026-05-05", amount: 5950 }] },
      { source: "lexoffice" },
    );
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  const payment = (date: string, amount: number) => ({ type: "partPaymentFinancialTransaction", date, amount });
  const balanced = (paidDate: string | null, items: ReturnType<typeof payment>[] = []) => ({ status: "balanced", openAmount: 0, paidDate, items });
  it.each([
    ["ohne Einzelzahlungen", balanced("2025-12-31")],
    ["mit zu kleiner Einzelzahlung", balanced("2025-12-31", [payment("2025-12-31", 5_950)])],
    ["mit Rückbuchung", balanced("2025-12-31", [payment("2025-11-03", 11_900), payment("2025-11-10", -11_900), payment("2025-12-31", 11_900)])],
  ])("zeigt eine ausgeglichene Altrechnung %s nur bis zum Jahr ihres Ausgleichs ungeklärt", async (_, stand) => {
    await f.legacy("paid", stand, { source: "lexoffice", date: "2025-10-01" });
    expect(await read.gesamtumsatzForYear(2025)).toMatchObject({ included: 0, complete: false });
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: true, items: [] });
  });
  it.each([
    ["ohne Zahldatum", "paid", balanced(null)],
    ["mit Zahldatum am 1. Januar", "paid", balanced("2026-01-01")],
    ["mit Einzelzahlung nach dem Zahldatum", "paid", balanced("2025-12-31", [payment("2025-12-31", 11_900), payment("2026-02-02", -11_900)])],
    ["mit undatierter Einzelzahlung", "paid", balanced("2025-12-31", [payment("", 5_950)])],
    ["mit offenem Rest", "paid", { ...balanced("2025-12-31"), openAmount: 5_950 }],
    // Ein bloßes „paid“ kann ersatzweise das Belegdatum tragen (paymentOf in accountable-mapping.ts)
    ["nur mit Status bezahlt", "paid", { ...balanced("2025-10-01"), status: "paid" }],
  ])("hält eine unklare Altrechnung %s im Folgejahr ungeklärt", async (_, status, stand) => {
    await f.legacy(status, stand, { source: "lexoffice", date: "2025-10-01" });
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  const teil = [payment("2025-12-10", 5_950)];
  const voll = [payment("2025-11-03", 11_900), payment("2025-11-10", -11_900), payment("2025-12-10", 11_900)];
  const web = { source: "lexoffice", raw: JSON.stringify({ taxType: "net", quelle: "lexware-web" }) };
  const fastbill = (PAID_DATE: string | null, STATE?: string) => ({ source: "fastbill", raw: JSON.stringify({ PAID_DATE, STATE }) });
  it.each([
    ["Lexware-Sicherung, Teilzahlung", web, teil, false],
    ["Lexware-Sicherung, voller Betrag", web, voll, true],
    ["FastBill ohne PAID_DATE, Teilzahlung", fastbill("0000-00-00 00:00:00"), teil, false],
    ["FastBill mit leerem PAID_DATE, Teilzahlung", fastbill(null), teil, false],
    ["FastBill ohne PAID_DATE, voller Betrag", fastbill("0000-00-00 00:00:00"), voll, true],
    ["FastBill mit PAID_DATE, Teilzahlung", fastbill("2025-12-10 00:00:00"), teil, true],
    ["FastBill bezahlt mit PAID_DATE, Teilzahlung", fastbill("2025-12-10 00:00:00", "paid"), teil, true],
    ["FastBill unbezahlt mit PAID_DATE, Teilzahlung", fastbill("2025-12-10 00:00:00", "unpaid"), teil, false],
    ["FastBill überfällig mit PAID_DATE, Teilzahlung", fastbill("2025-12-10 00:00:00", "Overdue"), teil, false],
    ["Papierkram-Export mit Bezahldatum ohne Zahlungszeilen", { source: "papierkram-export" }, [], true],
    ["Zuordnung über 0 € im Folgejahr", { source: "lexoffice" }, [...teil, payment("2026-01-15", 0)], true],
  ])("glaubt einem aus den Einzelzahlungen abgeleiteten Zahldatum nur bei vollem Betrag: %s", async (_, quelle, items, complete) => {
    await f.legacy("paid", balanced("2025-12-10", items), { ...quelle, date: "2025-10-01" });
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete });
  });
  it("glaubt dem Zahldatum eines nachgetragenen Stands nur bei vollem Betrag, weil er aus der Sicherung sein kann", async () => {
    const v = await f.legacy("open", { status: "open", openAmount: 11_900, paidDate: null, items: [] }, { source: "lexoffice", date: "2025-10-01" });
    await sql`insert into legacy_payment_states (voucher_id, import_id, as_of, status, payment, payment_ids, raw)
      values (${v.id}, ${v.importId}, '2026-02-01', 'paid', ${JSON.stringify(balanced("2025-12-10", teil))}::text::jsonb, '{}', '{}')`;
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  it("nimmt bei sevDesk nur payDate als Ausgleich, nicht das ersatzweise gespeicherte Belegdatum", async () => {
    await f.legacy("paid", balanced("2025-10-01"), { source: "sevdesk", date: "2025-10-01", raw: JSON.stringify({ payDate: "", taxRule: { id: "1" } }) });
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  it("deutet vatfree eines übernommenen Altbelegs nicht zur regulären Inlandsleistung um", async () => {
    const v = await f.legacy("open", { status: "open", openAmount: 11_900, paidDate: null, items: [] }, { raw: JSON.stringify({ taxType: "vatfree" }) });
    const invoice = await f.invoice();
    await sql`update invoices set lexoffice_voucher_id = ${v.id} where id = ${invoice}`;
    await f.allocate(await f.transaction(11_900), invoice, 11_900);
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: false });
  });
  it("zeigt freie Ausgangs-/Verrechnungsbuchung ohne Leistungsnachweis als ungeklärt", async () => {
    await f.journal("manuell", crypto.randomUUID(), [
      { account: "1200", debit: 11_900, credit: 0, taxCode: null },
      { account: "8400", debit: 0, credit: 10_000, taxCode: "USt19" },
      { account: "1776", debit: 0, credit: 1_900, taxCode: "USt19" },
    ]);
    const result = await read.gesamtumsatzForYear(2026);
    expect(result).toMatchObject({ included: 0, complete: false });
    expect(result.items).toContainEqual(expect.objectContaining({ source: "journal", decision: "unknown" }));
  });
  it("zählt Eröffnungsbuchung nicht als Zufluss", async () => {
    await f.journal("eroeffnung", crypto.randomUUID(), [
      { account: "1200", debit: 11_900, credit: 0, taxCode: null },
      { account: "9000", debit: 0, credit: 11_900, taxCode: null },
    ]);
    expect(await read.gesamtumsatzForYear(2026)).toMatchObject({ included: 0, complete: true });
  });
  it("liest den bestätigten Zahlungsbezug eines Journalimports, nicht dessen Rechnungsdatum", async () => {
    const original = await f.journal(
      "import",
      crypto.randomUUID(),
      [
        { account: "1400", debit: 11_900, credit: 0, taxCode: null },
        { account: "8400", debit: 0, credit: 10_000, taxCode: "USt19" },
        { account: "1776", debit: 0, credit: 1_900, taxCode: "USt19" },
      ],
      "2025-10-01",
    );
    const payment = await f.journal("import", crypto.randomUUID(), [
      { account: "1200", debit: 11_900, credit: 0, taxCode: null },
      { account: "1400", debit: 0, credit: 11_900, taxCode: null },
    ]);
    const [o] = await sql`insert into external_imports (source, external_id, kind, payload_hash, entry_id, payload)
      values ('test', 'invoice', 'journal', 'a', ${original}, '{}') returning id`;
    const [p] = await sql`insert into external_imports (source, external_id, kind, payload_hash, entry_id, payload)
      values ('test', 'payment', 'journal', 'b', ${payment}, '{}') returning id`;
    await sql`insert into external_import_settlements (payment_import_id, original_import_id) values (${p!.id}, ${o!.id})`;
    const result = await read.gesamtumsatzForYear(2026);
    expect(result).toMatchObject({ included: 0, complete: false });
    expect(result.items).toContainEqual(expect.objectContaining({ source: "journal", sourceId: payment, occurredOn: "2026-11-05", net: 10_000 }));
  });
});
