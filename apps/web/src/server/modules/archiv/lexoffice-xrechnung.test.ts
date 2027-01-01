import { readFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { fakeBrowser, runInConsole } from "./test-browser-skript.ts";

/*
 * XML von XRechnungen beim Umzug aus Lexware Office (#4515). Laut https://developers.lexware.io/docs/ (Files, Invoices, je
 * „Download“) ist das PDF einer XRechnung nur eine Vorschau und keine gültige E-Rechnung. Alle Daten erfunden.
 */
const packages = (path: string) => new URL(`../../../../../../packages/${path}`, import.meta.url);
const SCRIPT = readFileSync(new URL("../../../../public/lexware-sicherung.js", import.meta.url), "utf8");
const PDF = "%PDF-1.4\n% Vorschau\n%%EOF\n";
/** E-Rechnung aus den Fixtures mit der Nummer `number` */
const xrechnung = (number: string) => {
  const xml = readFileSync(packages("dokumente/test-fixtures/e-rechnung/abschlag-xrechnung-ubl.xml"), "utf8");
  return new TextEncoder().encode(xml.replace("<cbc:ID>2026-034</cbc:ID>", `<cbc:ID>${number}</cbc:ID>`));
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("Lexware Office, Public API: XML von XRechnungen (Postgres)", () => {
  let lex: typeof import("./lexoffice.ts");
  let archive: typeof import("./index.ts");
  let sql: postgres.Sql;
  const VOUCHER = JSON.parse(readFileSync(packages("import/test-fixtures/lexoffice/voucher-gross.json"), "utf8"));
  const INVOICE = JSON.parse(readFileSync(packages("import/test-fixtures/lexoffice/invoice-two-rates.json"), "utf8"));
  const state = { preview: false, list: [] as unknown[], asked: 0 };

  // Antwortet nach den Tabellen der Doku: ein XML-Original nur auf application/xml und */*, sonst seine PDF-Ansicht
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    const accept = new Headers(init?.headers).get("accept") ?? "";
    if (path === "/profile") return json({ organizationId: "o", companyName: "Testfirma" });
    if (path === "/posting-categories") return json([]);
    if (path === "/articles" || path === "/contacts" || path === "/recurring-templates") return json({ content: [], last: true });
    if (path === "/voucherlist") return json({ content: url.searchParams.get("archived") === "true" ? [] : state.list, last: true });
    if (path === `/vouchers/${VOUCHER.id}`) return json({ ...VOUCHER, files: ["datei-1"] });
    if (path === `/invoices/${INVOICE.id}`) return json({ ...INVOICE, electronicDocumentProfile: "XRechnung" });
    if (path === "/files/datei-1" && accept === "application/xml") state.asked += 1;
    if (path === "/files/datei-1" && ["*/*", "application/xml"].includes(accept))
      return new Response(xrechnung("4711"), { headers: { "content-type": "application/xml" } });
    if (path === "/files/datei-1" && !state.preview) return json({ message: "Fehler" }, 500);
    if (path === "/files/datei-1" || (path.endsWith("/file") && accept === "application/pdf"))
      return new Response(PDF, { headers: { "content-type": "application/pdf" } });
    return json({ message: "not found" }, 404);
  }) as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = await import("./lexoffice.ts");
    archive = await import("./index.ts");
    const { LexofficeClient } = await import("@haben/import");
    lex.setLexofficeClientFactory((o) => new LexofficeClient({ ...o, fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} }));
    await lex.saveApiKey(actor, "schluessel-1234567890-abcdefghij");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  const filesOf = (id: string) =>
    sql`select f.role, f.mime_type from lexoffice_voucher_files f join lexoffice_vouchers v on v.id = f.voucher_id where v.lexoffice_id = ${id} order by f.mime_type`;

  it("legt das XML einer empfangenen XRechnung ab, auch wenn ihre PDF-Ansicht noch fehlt", async () => {
    state.list = [{ id: VOUCHER.id, voucherType: "purchaseinvoice", voucherStatus: "paid", voucherNumber: "4711" }];
    await lex.startImport(actor, { wait: true });
    expect((await lex.latestImport())!.progress).toMatchObject({ imported: 1, files: 1, failed: [] });
    expect(await filesOf(VOUCHER.id)).toEqual([{ role: "anhang", mime_type: "application/xml" }]);
  });

  it("holt die PDF-Ansicht beim nächsten Lauf nach und schließt den Dateistand", async () => {
    state.preview = true;
    await lex.startImport(actor, { wait: true });
    expect((await lex.latestImport())!.progress).toMatchObject({ files: 1, nachgeladen: 1, failed: [] });
    expect(await filesOf(VOUCHER.id)).toEqual([
      { role: "anhang", mime_type: "application/pdf" },
      { role: "anhang", mime_type: "application/xml" },
    ]);
    const [row] = await sql`select id from lexoffice_vouchers where lexoffice_id = ${VOUCHER.id}`;
    expect((await archive.legacyVoucherDetail(row!.id))!.fileState.status).toBe("vollstaendig");
  });

  it("nennt eine verschickte XRechnung, deren XML die API nicht liefert", async () => {
    state.list = [{ id: INVOICE.id, voucherType: "invoice", voucherStatus: "paid", voucherNumber: "RE1019" }];
    await lex.startImport(actor, { wait: true });
    expect(await filesOf(INVOICE.id)).toEqual([{ role: "pdf", mime_type: "application/pdf" }]);
    const [row] = await sql`select id from lexoffice_vouchers where lexoffice_id = ${INVOICE.id}`;
    expect((await archive.legacyVoucherDetail(row!.id))!.fileState.status).toBe("anhang_fehlt");
  });

  it("fragt zu früher übernommenen PDF-Ansichten einmal nach dem XML und lädt es nach", async () => {
    // Stand einer früheren Version: nur die Ansicht im Archiv, kein Lauf hat nach dem XML gefragt
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from lexoffice_voucher_files where mime_type = 'application/xml'`;
      await tx`update lexoffice_imports set progress = progress - 'xmlGefragt'`;
    });
    state.asked = 0;
    await lex.startImport(actor, { wait: true });
    expect((await lex.latestImport())!.progress).toMatchObject({ nachgeladen: 1, xmlGefragt: true, failed: [] });
    expect((await filesOf(VOUCHER.id)).map((f) => f.mime_type)).toEqual(["application/pdf", "application/xml"]);
    await lex.startImport(actor, { wait: true });
    expect(state.asked).toBe(1);
  });
});

describe.skipIf(!testDatabaseUrl)("Lexware Office, Sicherung: XML verschickter XRechnungen (Postgres)", () => {
  let lex: typeof import("./lexoffice.ts");
  let archive: typeof import("./index.ts");
  let sql: postgres.Sql;
  let id = "";
  let backup: { name: string; bytes: Uint8Array }[] = [];

  /** Lässt das Skript laufen; `profile` ist das Kennzeichen der einzigen Rechnung */
  const runScript = async (profile: string) => {
    const sales = JSON.parse(readFileSync(packages("import/test-fixtures/lexoffice-web/sales-invoice.json"), "utf8"));
    // Annahme: Die Web-Oberfläche nennt den Wert wie die Public API („XRechnung“); das Feld selbst stammt aus ihrer Antwort
    sales.document.voucher.electronicDocumentProfile = profile;
    const fetchFn = async (path: string) => {
      const url = new URL(path, "https://app.lexware.de");
      if (url.pathname.endsWith("/v200/vouchers"))
        return json(url.searchParams.get("archived") ? { numFound: 0, content: [] } : { numFound: 1, content: [sales.list] });
      if (url.pathname.includes("/voucherDetails/")) return json(sales.details);
      if (url.pathname.includes("/sales-voucher/")) return json(sales.document, 423);
      if (url.pathname.includes("/salesVoucherPdf/")) return new Response(PDF, { headers: { "content-type": "application/pdf" } });
      return json({ elements: [], materials: [], content: [], totalRows: 0, totalPages: 1 });
    };
    const browser = fakeBrowser();
    const source = SCRIPT.replace("(async () =>", "return (async () =>");
    const location = { hostname: "app.lexware.de", origin: "https://app.lexware.de" };
    await runInConsole(source, { ...browser.globals, location, fetch: fetchFn, console: { log: () => {} } });
    return browser.downloads();
  };
  const states = () => sql`select state, role, created_by from legacy_file_states where voucher_id = ${id} order by created_at, id`;
  const fileCheck = async () =>
    (await archive.reconciliation()).years.find((y) => y.year === 2025)!.checks.find((c) => c.label === "Jeder Beleg hat eine Datei");

  beforeAll(async () => {
    sql = await setupTestDb();
    lex = await import("./lexoffice.ts");
    archive = await import("./index.ts");
    backup = await runScript("XRechnung");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("meldet das fehlende XML am Beleg und im Abgleich, bei weiteren Läufen nur einmal", async () => {
    await lex.startWebImport(actor, backup, { wait: true });
    const [row] = await sql`select id from lexoffice_vouchers where number = 'RE0042'`;
    id = row!.id;
    await lex.startWebImport(actor, backup, { wait: true });
    expect(await states()).toEqual([{ state: "anhang_fehlt", role: "xml", created_by: actor }]);
    expect(await fileCheck()).toMatchObject({ ok: false, detail: "1 mit fehlendem Anhang" });
    const { fileState } = (await archive.legacyVoucherDetail(id))!;
    expect(fileState).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
    expect(fileState.reloadIssue).toBe("Das XML der E-Rechnung fehlt. Lade es in Lexware Office herunter und reiche es am Beleg unter „Dateistand“ nach.");
  });

  it("nimmt beim Nachreichen nur das XML dieser Rechnung an", async () => {
    const attach = (bytes: Uint8Array) => archive.attachLexofficeXml(actor, id, { filename: "rechnung.xml", bytes });
    await expect(attach(new TextEncoder().encode(PDF))).rejects.toThrow("Wähle das XML der E-Rechnung.");
    await expect(attach(new TextEncoder().encode("<?xml version='1.0'?><a/>"))).rejects.toThrow("Das XML ist keine lesbare E-Rechnung.");
    await expect(attach(xrechnung("RE0043"))).rejects.toThrow("Das XML gehört zu Rechnung RE0043, nicht zu RE0042.");
    expect(await states()).toHaveLength(1);
  });

  it("schließt den Dateistand mit dem nachgereichten XML; ein weiterer Lauf öffnet ihn nicht wieder", async () => {
    await archive.attachLexofficeXml(actor, id, { filename: "RE0042.xml", bytes: xrechnung("RE0042") });
    await lex.startWebImport(actor, backup, { wait: true });
    expect((await states()).map((s) => s.state)).toEqual(["anhang_fehlt", "nachgeladen"]);
    const files = await sql`select role, mime_type, filename from lexoffice_voucher_files where voucher_id = ${id} order by role`;
    expect(files).toEqual([
      { role: "pdf", mime_type: "application/pdf", filename: expect.any(String) },
      { role: "xml", mime_type: "application/xml", filename: "RE0042.xml" },
    ]);
    expect(await fileCheck()).toMatchObject({ ok: true });
    await expect(archive.attachLexofficeXml(actor, id, { filename: "RE0042.xml", bytes: xrechnung("RE0042") })).rejects.toThrow(
      "Zu diesem Beleg liegt schon ein XML im Archiv.",
    );
  });

  it("meldet nichts bei ZUGFeRD: Dort steckt das XML im PDF", async () => {
    await sql.end();
    sql = await setupTestDb();
    await lex.startWebImport(actor, await runScript("EN16931"), { wait: true });
    expect(await fileCheck()).toMatchObject({ ok: true, detail: "alle mit Datei" });
  });

  it("nimmt das XML auch an, wenn Haben die XRechnung nicht erkannt hat", async () => {
    const [row] = await sql`select id from lexoffice_vouchers where number = 'RE0042'`;
    expect((await archive.legacyVoucherDetail(row!.id))!.fileState).toMatchObject({ status: "vollstaendig", canAttachXml: true });
    await archive.attachLexofficeXml(actor, row!.id, { filename: "RE0042.xml", bytes: xrechnung("RE0042") });
    expect((await archive.legacyVoucherDetail(row!.id))!.fileState).toMatchObject({ status: "vollstaendig", canAttachXml: false });
  });

  it("nennt das fehlende XML weiter, wenn eine spätere Sicherung das PDF nachbringt", async () => {
    await sql.end();
    sql = await setupTestDb();
    // Das PDF steht im Beleg, die Datei fehlt aber im ZIP (#1504)
    const ohnePdf = backup.map((part) => ({
      ...part,
      bytes: zipSync(Object.fromEntries(Object.entries(unzipSync(part.bytes)).filter(([name]) => !name.startsWith("dateien/")))),
    }));
    await lex.startWebImport(actor, ohnePdf, { wait: true });
    await lex.startWebImport(actor, backup, { wait: true });
    const [row] = await sql`select id from lexoffice_vouchers where number = 'RE0042'`;
    expect((await archive.legacyVoucherDetail(row!.id))!.fileState).toMatchObject({ status: "anhang_fehlt", canAttachXml: true });
    await lex.startWebImport(actor, backup, { wait: true });
    expect(await sql`select state, role from legacy_file_states where voucher_id = ${row!.id} order by created_at, id`).toEqual([
      { state: "abruf_fehlgeschlagen", role: "pdf" },
      { state: "nachgeladen", role: "pdf" },
      { state: "anhang_fehlt", role: "xml" },
    ]);
  });

  it("vermerkt das fehlende XML auch bei einem Beleg, den eine frühere Version ohne Vermerk übernommen hat", async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from legacy_file_states`;
    });
    await lex.startWebImport(actor, backup, { wait: true });
    expect(await fileCheck()).toMatchObject({ ok: false, detail: "1 mit fehlendem Anhang" });
  });
});
