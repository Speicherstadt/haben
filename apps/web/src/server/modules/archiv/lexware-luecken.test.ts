import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Kleinere Lücken im Umzug aus Lexware Office (#4520). Antworten nach https://developers.lexware.io/docs/, alle Daten erfunden. */
type Obj = Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pdf = (text: string) => new Response(`%PDF-1.4\n% ${text}\n%%EOF\n`, { headers: { "content-type": "application/pdf" } });

/** Bestand der nachgebauten API; `files` nennt die abrufbaren Dateien, bei Rechnungen unter der Kennung des Belegs */
const account = {
  contacts: [] as Obj[],
  categories: [] as Obj[],
  list: [] as Obj[],
  docs: {} as Record<string, Obj>,
  payments: {} as Record<string, Obj>,
  files: new Set<string>(),
  broken: new Set<string>(),
};

const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const [resource = "", id = "", sub] = url.pathname.replace(/^\/v1\//, "").split("/");
  if (resource === "profile") return json({ organizationId: "o", companyName: "Testfirma" });
  if (resource === "articles") return json({ content: [], last: true });
  if (resource === "posting-categories") return json(account.categories);
  if (resource === "contacts") return json({ content: account.contacts, last: true });
  if (resource === "voucherlist") return json({ content: url.searchParams.get("archived") === "false" ? account.list : [], last: true });
  if (resource === "payments") return account.payments[id] ? json(account.payments[id]) : json({ message: "not found" }, 404);
  const isFile = resource === "files" || sub === "file";
  if (isFile && new Headers(init?.headers).get("accept") === "application/xml") return json({}, 406);
  if (isFile && account.broken.has(id)) return json({}, 500);
  if (isFile) return account.files.has(id) ? pdf(id) : json({}, 404);
  return account.docs[id] && !sub ? json(account.docs[id]) : json({ message: "not found" }, 404);
}) as typeof fetch;

const listItem = (id: string, voucherType: string, extra: Obj = {}): Obj => ({ id, voucherType, voucherStatus: "open", voucherNumber: id, ...extra });
const sales = (id: string, extra: Obj = {}): Obj => ({
  id,
  voucherStatus: "open",
  voucherNumber: id,
  voucherDate: "2025-03-10T00:00:00.000+01:00",
  address: { name: "Muster GmbH" },
  totalPrice: { currency: "EUR", totalNetAmount: 1000, totalGrossAmount: 1190, totalTaxAmount: 190 },
  taxAmounts: [{ taxRatePercentage: 19, taxAmount: 190, netAmount: 1000 }],
  taxConditions: { taxType: "net" },
  ...extra,
});
const purchase = (id: string, extra: Obj = {}): Obj => ({
  id,
  type: "purchaseinvoice",
  voucherStatus: "open",
  voucherNumber: id,
  voucherDate: "2025-03-10T00:00:00.000+01:00",
  totalGrossAmount: 119,
  totalTaxAmount: 19,
  taxType: "gross",
  voucherItems: [{ amount: 119, taxAmount: 19, taxRatePercent: 19, categoryId: "k1" }],
  files: [],
  ...extra,
});
const open = (openAmount: number, paymentStatus: string): Obj => ({ openAmount, currency: "EUR", paymentStatus, voucherStatus: "open", paymentItems: [] });

describe.skipIf(!testDatabaseUrl)("Umzug aus Lexware Office: kleinere Lücken (Postgres)", () => {
  let lexoffice: typeof import("./lexoffice.ts");
  let legacy: typeof import("./legacy-open.ts") & typeof import("./umzug-belege.ts");
  let sql: postgres.Sql;

  /** Ein Abruf; gibt Status und Fortschritt des Laufs zurück */
  const run = async () => {
    await lexoffice.startImport("test-user", { wait: true });
    const { status, error, progress } = (await lexoffice.latestImport())!;
    return { status, error, ...progress };
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = await import("./lexoffice.ts");
    legacy = { ...(await import("./legacy-open.ts")), ...(await import("./umzug-belege.ts")) };
    const { LexofficeClient } = await import("@haben/import");
    lexoffice.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await lexoffice.saveApiKey("test-user", "schluessel-1234567890-abcdefghij");
  }, 60_000);
  beforeEach(() => {
    Object.assign(account, {
      contacts: [],
      categories: [{ id: "k1", name: "Bürobedarf", type: "outgo" }],
      list: [],
      docs: {},
      payments: {},
      files: new Set(),
      broken: new Set(),
    });
  });
  afterAll(async () => {
    await sql?.end();
  });

  it("nennt den Lieferanten am Eingangsbeleg und am übernommenen Posten", async () => {
    // contactName trägt /vouchers laut Doku nur beim Sammelkontakt
    account.contacts = [{ id: "c1", roles: { vendor: { number: 70001 } }, person: { firstName: "Erika", lastName: "Musterfrau" } }];
    account.list = [
      listItem("ER-1", "purchaseinvoice", { contactId: "c1", contactName: "Musterfrau, Erika" }),
      listItem("ER-2", "purchaseinvoice", { contactId: "c-fehlt", contactName: "Papier Süd GmbH" }),
      listItem("ER-3", "purchaseinvoice", { contactId: null, contactName: "Sammellieferant" }),
    ];
    account.docs["ER-1"] = purchase("ER-1", { contactId: "c1", files: ["datei-er-1"] });
    account.docs["ER-2"] = purchase("ER-2", { contactId: "c-fehlt" });
    account.docs["ER-3"] = purchase("ER-3", { contactName: "Kiosk am Markt" });
    account.payments["ER-1"] = open(119, "openExpense");
    account.files.add("datei-er-1");
    expect(await run()).toMatchObject({ status: "fertig", imported: 3 });
    const names = await sql`select number, contact_name from lexoffice_vouchers where number like 'ER-%' order by number`;
    expect(names.map((n) => n.contact_name)).toEqual(["Erika Musterfrau", "Papier Süd GmbH", "Kiosk am Markt"]);

    const item = (await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "ER-1")!;
    const taken = await legacy.takeOverLegacyItem("test-user", item.id, "2025-12-31");
    expect(await sql`select supplier_name from documents where id = ${taken.id}`).toEqual([{ supplier_name: "Erika Musterfrau" }]);
  });

  it("holt eine Datei, die in Lexware Office erst nach dem ersten Abruf dazukam", async () => {
    account.list = [
      listItem("OD-1", "purchaseinvoice"),
      listItem("OD-2", "purchaseinvoice"),
      listItem("OD-3", "purchaseinvoice"),
      listItem("OD-4", "invoice"),
      listItem("OD-5", "invoice"),
    ];
    for (const id of ["OD-1", "OD-2", "OD-3"]) account.docs[id] = purchase(id);
    for (const id of ["OD-4", "OD-5"]) account.docs[id] = sales(id);
    expect(await run()).toMatchObject({ imported: 5, files: 0, failed: [] });

    // OD-1 bekommt eine Datei, OD-2 eine, die der Abruf nicht herausgibt, OD-4 ihr PDF, OD-3 und OD-5 bleiben ohne
    account.docs["OD-1"] = purchase("OD-1", { files: ["datei-od-1"] });
    account.docs["OD-2"] = purchase("OD-2", { files: ["datei-od-2"] });
    account.files = new Set(["datei-od-1", "OD-4"]);
    expect(await run()).toMatchObject({ imported: 0, nachgeladen: 2, files: 2, skipped: 3, failed: [] });
    const states = async () =>
      (
        await sql`select v.number, (select count(*)::int from lexoffice_voucher_files f where f.voucher_id = v.id) as files,
          (select s.state from legacy_file_states s where s.voucher_id = v.id order by s.created_at desc, s.id desc limit 1) as state
        from lexoffice_vouchers v where v.number like 'OD-%' order by v.number`
      ).map((r) => [r.number, r.files, r.state]);
    expect(await states()).toEqual([
      ["OD-1", 1, "nachgeladen"],
      ["OD-2", 0, "abruf_fehlgeschlagen"],
      ["OD-3", 0, null],
      ["OD-4", 1, "nachgeladen"],
      ["OD-5", 0, null],
    ]);

    // Ein dritter Lauf holt nur noch, was fehlt
    account.files.add("datei-od-2");
    expect(await run()).toMatchObject({ nachgeladen: 1, files: 1, skipped: 4, failed: [] });
    expect((await states())[1]).toEqual(["OD-2", 1, "nachgeladen"]);
  });

  it("hängt keine spätere Datei an einen Beleg, der in Lexware Office seit der Archivierung geändert ist", async () => {
    account.list = [listItem("GE-1", "purchaseinvoice"), listItem("GE-2", "purchaseinvoice")];
    account.docs["GE-1"] = purchase("GE-1");
    account.docs["GE-2"] = purchase("GE-2", { files: ["datei-ge-2"] });
    expect(await run()).toMatchObject({ imported: 2, files: 0 });

    const changed = { totalGrossAmount: 1190, totalTaxAmount: 190, voucherItems: [{ amount: 1190, taxAmount: 190, taxRatePercent: 19, categoryId: "k1" }] };
    account.docs["GE-1"] = purchase("GE-1", { ...changed, files: ["datei-ge-1"] });
    account.docs["GE-2"] = purchase("GE-2", { ...changed, files: ["datei-ge-2"] });
    account.files = new Set(["datei-ge-1", "datei-ge-2"]);
    const second = await run();
    expect(second).toMatchObject({ files: 0, failed: [{ number: "GE-1" }, { number: "GE-2" }] });
    expect(second.failed[0]!.message).toContain("Seit der Archivierung in Lexware Office geändert");
  });

  it("läuft weiter, wenn ein Beleg ein unerwartetes Feld „ohneBeleg“ trägt", async () => {
    account.list = [listItem("OB-1", "purchaseinvoice")];
    account.docs["OB-1"] = purchase("OB-1", { ohneBeleg: "kaputt" });
    await run();
    expect(await run()).toMatchObject({ status: "fertig", skipped: 1 });
  });

  it("holt die neue Datei, wenn eine fehlgeschlagene in Lexware Office ersetzt wurde", async () => {
    account.list = [listItem("ER-9", "purchaseinvoice")];
    account.docs["ER-9"] = purchase("ER-9", { files: ["datei-alt"] });
    expect(await run()).toMatchObject({ imported: 1, files: 0 });
    account.docs["ER-9"] = purchase("ER-9", { files: ["datei-neu"] });
    account.files = new Set(["datei-neu"]);
    expect(await run()).toMatchObject({ nachgeladen: 1, files: 1, failed: [] });
    await run();
    expect(
      await sql`select state from legacy_file_states s join lexoffice_vouchers v on v.id = s.voucher_id where v.number = 'ER-9' order by s.created_at, s.id`,
    ).toEqual([{ state: "abruf_fehlgeschlagen" }, { state: "nachgeladen" }]);
  });

  it("vermerkt an einer Rechnung ohne Datei keinen Fehler, wenn nur der Abruf scheitert", async () => {
    account.list = [listItem("OP-1", "invoice")];
    account.docs["OP-1"] = sales("OP-1");
    expect(await run()).toMatchObject({ imported: 1, files: 0 });
    account.broken = new Set(["OP-1"]);
    expect(await run()).toMatchObject({ skipped: 0, failed: [{ number: "OP-1" }] });
    expect(await sql`select 1 from legacy_file_states s join lexoffice_vouchers v on v.id = s.voucher_id where v.number = 'OP-1'`).toHaveLength(0);
    account.broken = new Set();
    expect(await run()).toMatchObject({ skipped: 1, failed: [] });
  });

  it("übernimmt Kontakte und Belege mit einem Zeichen, das Postgres nicht speichert", async () => {
    account.contacts = [{ id: "c9", roles: { customer: { number: 10009 } }, company: { name: "Null\u0000byte GmbH" } }];
    account.list = [listItem("NB-1", "invoice"), listItem("NB-2", "purchaseinvoice")];
    account.docs["NB-1"] = sales("NB-1", { address: { contactId: "c9", name: "Null\u0000byte GmbH" } });
    account.docs["NB-2"] = purchase("NB-2", { remark: "Papier\u0000" });
    expect(await run()).toMatchObject({ status: "fertig", error: null, contacts: 1, imported: 2, failed: [] });
    expect(await sql`select name from contacts where lexoffice_id = 'c9'`).toEqual([{ name: "Nullbyte GmbH" }]);
    expect(await sql`select contact_name from lexoffice_vouchers where number = 'NB-1'`).toEqual([{ contact_name: "Nullbyte GmbH" }]);
  });

  it("übernimmt Belege, deren Kategorie, Zahlung oder Name in der Belegliste ein solches Zeichen trägt", async () => {
    account.categories = [{ id: "k1", name: "Büro\u0000bedarf", type: "outgo" }];
    // Den Namen nennt nur die Belegliste
    account.list = [listItem("NB-3", "purchaseinvoice", { contactName: "Kio\u0000sk" })];
    account.docs["NB-3"] = purchase("NB-3");
    account.payments["NB-3"] = open(119, "open\u0000Expense");
    expect(await run()).toMatchObject({ imported: 1, failed: [] });
    expect(await sql`select categories->0->>'name' as name, contact_name from lexoffice_vouchers where number = 'NB-3'`).toEqual([
      { name: "Bürobedarf", contact_name: "Kiosk" },
    ]);
  });
});
