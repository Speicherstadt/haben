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
});
