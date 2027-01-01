// Aus dem TDD-Review zu #1911: der Vergleich, bevor ein fehlendes PDF nachgeholt wird. Namen, Nummern und Beträge erfunden.
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Form nach developers.lexware.io (Quotations Endpoint, Voucherlist Endpoint) bzw. test-fixtures/lexoffice-web/README.md
const fixture = (pfad: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../../../packages/import/test-fixtures/${pfad}`, import.meta.url), "utf8"));

const QUOTATION = fixture("lexoffice/quotation.json");
const ID = QUOTATION.id as string;
const PDF = new TextEncoder().encode("%PDF-1.4\n% Angebot\n%%EOF\n");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Nachgebaute Public API mit einem Angebot; `mitPdf` entscheidet, ob /file ein PDF liefert */
function fakeApi(angebot: Record<string, unknown>, mitPdf: boolean) {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    if (path === "/voucherlist") {
      const content =
        url.searchParams.get("archived") === "true"
          ? []
          : [{ id: ID, voucherType: "quotation", voucherStatus: angebot.voucherStatus, voucherNumber: angebot.voucherNumber, archived: false }];
      return json({ content, first: true, last: true, totalPages: 1, totalElements: content.length, number: 0, size: 250, numberOfElements: content.length });
    }
    if (path === `/quotations/${ID}`) return json(angebot);
    if (path === `/quotations/${ID}/file` && mitPdf) {
      return new Response(PDF, { headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="AG0001.pdf"' } });
    }
    return json({ message: "Not Found" }, 404);
  }) as typeof fetch;
}

describe.skipIf(!testDatabaseUrl)("Auftragsdokumente aus Lexware Office: Vergleich vor dem Nachholen des PDFs (Postgres)", () => {
  let sql: postgres.Sql;
  let auftraege: typeof import("./lexoffice-auftraege.ts");
  let importPkg: typeof import("@haben/import");
  let importId: string;

  const lauf = async (quelle: import("@haben/import").LexofficeSource) => {
    const progress = { failed: [] } as unknown as LexofficeImportProgress;
    await auftraege.importLexofficeOrders("test-user", importId, quelle, progress, new AbortController().signal, async () => {});
    return progress;
  };
  const api = (mitPdf: boolean, aenderung: Record<string, unknown> = {}) =>
    new importPkg.LexofficeClient({
      apiKey: "schluessel",
      fetch: fakeApi({ ...QUOTATION, ...aenderung }, mitPdf),
      minIntervalMs: 0,
      maxRetries: 0,
      sleep: async () => {},
    });
  /** Dasselbe Angebot in der Form der Web-Oberfläche: gleiche Nummer, gleiches Datum, gleiche Anschrift, gleiche Position, gleiche Summen */
  const sicherung = (mitPdf: boolean, status?: string) => {
    const web = fixture("lexoffice-web/quotation.json") as { list: Record<string, unknown>; document: { voucher: Record<string, unknown> } };
    const contactId = (QUOTATION.address as { contactId: string }).contactId;
    const pfad = `dateien/${ID}/1-Angebot_AG0001.pdf`;
    const eintrag = {
      ...web,
      list: { ...web.list, entityId: ID, contactId, ...(status ? { billingStatus: status } : {}) },
      document: {
        ...web.document,
        salesVoucherId: ID,
        voucher: { ...web.document.voucher, contactId, voucherDate: QUOTATION.voucherDate, ...(status ? { voucherStatus: status } : {}) },
      },
      files: mitPdf ? [{ path: pfad, role: "pdf", mimeType: "application/pdf", filename: "Angebot_AG0001.pdf" }] : [],
    };
    return importPkg.webExportSource({
      createdAt: "2026-01-05T10:00:00.000Z",
      contacts: [],
      articles: [],
      articlesProblem: null,
      entries: new Map([[ID, eintrag as never]]),
      files: new Map(mitPdf ? [[pfad, PDF]] : []),
      failures: new Map(),
      entryDates: new Map(),
    });
  };
  const dateien = async () =>
    (await sql`select f.filename from legacy_order_files f join legacy_order_documents d on d.id = f.order_id where d.number = 'AG0001'`).map(
      (r) => r.filename as string,
    );

  beforeAll(async () => {
    sql = await setupTestDb();
    auftraege = await import("./lexoffice-auftraege.ts");
    importPkg = await import("@haben/import");
    await sql`select set_config('haben.actor', 'test', false)`;
    const [row] = await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`;
    importId = row!.id as string;
  }, 120_000);

  beforeEach(async () => {
    await leeren(sql)`truncate legacy_order_files, legacy_order_documents cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  // introduction, remark und expirationDate stehen auf dem PDF (developers.lexware.io, Quotations Properties:
  // „An introductory text / header“, „A closing text note“, „The instant of time when the quotation will expire“)
  it.each([
    ["die Einleitung", { introduction: "Neues Angebot nach unserem Telefonat:" }],
    ["der Schlusstext", { remark: "Preise gültig bei Abnahme bis Jahresende." }],
    ["die Gültigkeit", { expirationDate: "2025-12-31T00:00:00.000+01:00" }],
  ])("hängt das PDF nicht an, wenn sich seit der Archivierung %s geändert hat", async (_was, aenderung) => {
    // Erster Lauf: Angebot ohne PDF archiviert
    expect((await lauf(api(false))).lexofficeOrders).toEqual({ imported: 1, known: 0, withoutPdf: 1, pdfNachgeholt: 0 });
    // Zweiter Lauf: Lexware Office liefert jetzt ein PDF, das Angebot ist inzwischen ein anderes
    const progress = await lauf(api(true, aenderung));
    expect(await dateien()).toEqual([]);
    expect(progress.lexofficeOrders).toMatchObject({ pdfNachgeholt: 0 });
    expect(progress.failed).toEqual([
      { lexofficeId: `lexoffice/quotation/${ID}`, number: "AG0001", message: expect.stringContaining("Seit der Archivierung in Lexware Office geändert") },
    ]);
  });

  // docs/lexoffice.md schickt nach dem Abruf über die API zum Skript („Bei Umzug per API: Buchungen ohne Beleg
  // mit dem Skript nachgeholt“) und verspricht: „Ein neuer Abruf oder eine neue Sicherung … versucht ein fehlendes PDF noch einmal“
  it("holt das fehlende PDF aus der Sicherung nach, wenn das unveränderte Angebot zuvor über die API archiviert wurde", async () => {
    expect((await lauf(api(false))).lexofficeOrders).toMatchObject({ imported: 1, withoutPdf: 1 });
    const progress = await lauf(sicherung(true));
    expect(progress.failed).toEqual([]);
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 1, withoutPdf: 0, pdfNachgeholt: 1 });
    expect(await dateien()).toEqual(["Angebot_AG0001.pdf"]);
  });

  it("holt das fehlende PDF über die API nach, wenn das unveränderte Angebot zuvor aus einer Sicherung ohne PDF archiviert wurde", async () => {
    expect((await lauf(sicherung(false))).lexofficeOrders).toMatchObject({ imported: 1, withoutPdf: 1 });
    const progress = await lauf(api(true));
    expect(progress.failed).toEqual([]);
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 1, withoutPdf: 0, pdfNachgeholt: 1 });
    expect(await dateien()).toEqual(["AG0001.pdf"]);
  });

  it("holt das fehlende PDF aus einer neuen Sicherung nach, wenn das unveränderte Angebot zuvor aus einer Sicherung ohne PDF archiviert wurde", async () => {
    expect((await lauf(sicherung(false, "open"))).lexofficeOrders).toMatchObject({ imported: 1, withoutPdf: 1 });
    const progress = await lauf(sicherung(true, "accepted"));
    expect(progress.failed).toEqual([]);
    expect(progress.lexofficeOrders).toEqual({ imported: 0, known: 1, withoutPdf: 0, pdfNachgeholt: 1 });
    expect(await dateien()).toEqual(["Angebot_AG0001.pdf"]);
  });
});
