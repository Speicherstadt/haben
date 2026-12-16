import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixture, innerZip, unmaskedStack10, zip } from "../../../../../../packages/import/src/sevdesk/export/testzip.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

/*
 * DATEV-Export über die API (#472): ein POST für den Auftrag, danach nur GET, die ZIP denselben Weg wie ein Upload. Die ZIP
 * entsteht wie im E2E-Test aus den Testdaten in packages/import/test-fixtures/sevdesk, Version 1.0, Jahr 2024.
 */
const zeitraum = "20240101_20241231";
const exportZip = () =>
  zip({
    [`EXTF_Buchungsstapel_${zeitraum}.csv`]: unmaskedStack10(),
    [`EXTF_GP_Stamm_${zeitraum}.csv`]: fixture("buchhaltung-1.0/extf-gp-stamm.csv"),
    [`DATEV_Rechnungsausgang_${zeitraum}.zip`]: innerZip(fixture("buchhaltung-1.0/document-rechnungsausgang.xml")),
    [`DATEV_Rechnungseingang_${zeitraum}.zip`]: innerZip(fixture("buchhaltung-1.0/document-rechnungseingang.xml")),
  });
const LINK = "https://bucket.s3.eu-central-1.amazonaws.com/export.zip?X-Amz-Signature=abc";
const NAME = "BITTE-ENTPACKEN_Buchungsstapel_und_Belegbilder_1_1_20240101_bis_20241231.zip";

describe.skipIf(!testDatabaseUrl)("sevDesk: DATEV-Export über die API (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let api: typeof import("./sevdesk-datev-api.ts");
  let sev: typeof import("./sevdesk-export.ts");
  let calls: { method: string; path: string; query: URLSearchParams; auth: string | null }[] = [];
  let antwort: (path: string, method: string) => Response | undefined = () => undefined;
  const sleep = async () => {};

  beforeAll(async () => {
    sql = await setupTestDb();
    const sevdesk = await import("./sevdesk.ts");
    api = await import("./sevdesk-datev-api.ts");
    sev = await import("./sevdesk-export.ts");
    const importPkg = await import("@haben/import");
    const fake = sevdeskFakeFetch(({ path, method, url, headers }) => {
      calls.push({ method, path, query: url.searchParams, auth: headers.get("authorization") });
      return antwort(path, method);
    });
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep,
          // Der Download geht an den Dateispeicher, nicht an sevDesk
          fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input));
            if (url.hostname.endsWith("amazonaws.com")) {
              calls.push({ method: init?.method ?? "GET", path: "S3", query: url.searchParams, auth: new Headers(init?.headers).get("authorization") });
              return new Response(new Blob([exportZip() as Uint8Array<ArrayBuffer>]), { headers: { "content-type": "binary/octet-stream" } });
            }
            return fake(input, init);
          }) as typeof fetch,
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    calls = [];
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
    });
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
    let fortschritt = 0;
    antwort = (path, method) => {
      if (path === "/Export/createDatevCsvZipExportJob" && method === "POST") return json({ objects: "job-1" }, 201);
      if (path === "/Progress/generateDownloadHash") return json({ objects: { progressHash: "hash_job-1" } });
      // Erst kennt sevDesk den Auftrag nicht, dann halb, dann fertig
      if (path === "/Progress/getProgress") {
        fortschritt += 1;
        return json({ objects: fortschritt === 1 ? false : { percent: fortschritt === 2 ? 50 : 100, current: 100, errors: [], total: 100, failure: false } });
      }
      if (path === "/ExportJob/jobDownloadInfo") return json({ objects: { jobId: "job-1", link: LINK, filename: NAME } });
    };
  });

  it("gibt den Export mit einem POST in Auftrag, holt ihn per GET und prüft ihn wie einen Upload, ohne etwas anzulegen", async () => {
    const analyse = await api.holeSevdeskDatevExport(2024, { sleep });
    expect(analyse).toMatchObject({ filename: NAME, years: [2024], zipArchived: false });
    expect(analyse.stacks.map((s) => s.state)).toEqual(["neu"]);
    const post = calls.filter((c) => c.method !== "GET");
    expect(post.map((c) => [c.method, c.path, c.query.get("enshrineDocuments"), c.query.get("startDate"), c.query.get("endDate")])).toEqual([
      ["POST", "/Export/createDatevCsvZipExportJob", "false", "1704063600", "1735685999"],
    ]);
    expect(calls.find((c) => c.path === "S3")?.auth).toBeNull();
    expect(calls.some((c) => /updateExportConfig|enshrine/i.test(c.path))).toBe(false);
    expect((await sql`select count(*)::int as n from archive_files`)[0]!.n).toBe(0);

    // Übernehmen wie beim Upload: ZIP und Buchungsstapel ins Archiv
    const id = await sev.startSevdeskExportImport("test-user", { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))!.status).toBe("fertig");
    const kinds = await sql<{ kind: string }[]>`select kind from archive_files order by kind`;
    expect(kinds.map((k) => k.kind)).toEqual(["datev", "sonstiges"]);
    // Ohne Belegbilder legt der API-Weg keine Belege an, auch ohne Belege aus der API im Jahr: die kommen aus Schritt 2
    const [belege] = await sql`select count(*)::int as n from lexoffice_vouchers where source = 'sevdesk-export'`;
    expect(belege!.n).toBe(0);
    expect(analyse.nurStapel).toBe(true);
  });

  it("verweist auf den Upload, wenn sevDesk den Auftrag ablehnt, und versucht nichts weiter", async () => {
    antwort = (path) => (path === "/Export/createDatevCsvZipExportJob" ? json({ error: { message: "accountingYearBegin is not set" } }, 400) : undefined);
    await expect(api.holeSevdeskDatevExport(2024, { sleep })).rejects.toThrow(/abgelehnt: .*accountingYearBegin.*von Hand hoch/);
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(1);
    expect(calls.some((c) => c.path.startsWith("/Progress") || c.path.startsWith("/ExportJob"))).toBe(false);
  });

  it("meldet einen Fehler im Export mit Verweis auf den Upload", async () => {
    const ok = antwort;
    antwort = (path, method) =>
      path === "/Progress/getProgress" ? json({ objects: { percent: 30, current: 30, errors: ["x"], total: 100, failure: true } }) : ok(path, method);
    await expect(api.holeSevdeskDatevExport(2024, { sleep })).rejects.toThrow(/Fehler beim Export.*von Hand hoch/);
  });

  it("gibt nach fünf Minuten ohne fertigen Export auf", async () => {
    const ok = antwort;
    antwort = (path, method) =>
      path === "/Progress/getProgress" ? json({ objects: { percent: 10, current: 10, errors: [], total: 100, failure: false } }) : ok(path, method);
    await expect(api.holeSevdeskDatevExport(2024, { sleep })).rejects.toThrow(/nicht fertig/);
    expect(calls.some((c) => c.path === "S3")).toBe(false);
  });

  it("setzt einen angenommenen Auftrag nach einem Fehler fort, statt einen zweiten anzulegen", async () => {
    const ok = antwort;
    let einmalKaputt = true;
    antwort = (path, method) => {
      if (path === "/Progress/getProgress" && einmalKaputt) {
        einmalKaputt = false;
        return json({ error: { message: "kaputt" } }, 500);
      }
      return ok(path, method);
    };
    await expect(api.holeSevdeskDatevExport(2023, { sleep })).rejects.toThrow(/ließ sich nicht abholen/);
    await api.holeSevdeskDatevExport(2023, { sleep });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("übernimmt nur die Vorschau, die die Person gesehen hat", async () => {
    const erste = await api.holeSevdeskDatevExport(2024, { sleep });
    // Ein zweiter Tab lädt inzwischen einen anderen Export hoch
    const andere = zip({
      [`EXTF_Buchungsstapel_${zeitraum}.csv`]: unmaskedStack10(),
      [`EXTF_GP_Stamm_${zeitraum}.csv`]: fixture("buchhaltung-1.0/extf-gp-stamm.csv"),
      [`DATEV_Rechnungsausgang_${zeitraum}.zip`]: innerZip(fixture("buchhaltung-1.0/document-rechnungsausgang.xml")),
    });
    await sev.analyseSevdeskExport(andere, "anderer.zip");
    await expect(sev.startSevdeskExportImport("test-user", { wait: true, pruefsumme: erste.pruefsumme })).rejects.toThrow(/nicht mehr aktuell/);
  });
});
