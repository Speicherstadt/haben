import { readFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FASTBILL_YEARS_MARKER as YEARS_MARKER } from "../../../lib/fastbill-skript.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { fakeBrowser, runInConsole } from "./test-browser-skript.ts";

/*
 * Das echte Browser-Skript aus apps/web/public mit den Jahren, wie Haben sie einsetzt, gegen eine nachgebaute Exportseite
 * „Buchungen im DATEV-Format“ von my.fastbill.com (#2027); seine ZIP geht wie in „Ins Archiv legen“ durch archiveUpload ins Archiv. Nummern, Namen und
 * Beträge sind erfunden.
 */

const SCRIPT = readFileSync(new URL("../../../../public/fastbill-datev.js", import.meta.url), "utf8");
/** Feste Adresse der Seite „Buchungen im DATEV-Format“, wie sie im Skript steht */
const EXPORT_PAGE = "https://my.fastbill.com/index.php?s=igRSeBR7eUefL_NIo6X5PyoQFaiamDpDvkATdgED89s";
const ACTION = "index.php?s=Export456";

/** Buchungsstapel, wie FastBill ihn für ein Jahr liefert: Kopf, Spaltennamen, je Buchung eine Zeile */
const stapel = (year: number, rows: string[]) =>
  new TextEncoder().encode(
    [
      `"EXTF";700;21;"Buchungsstapel";13;20261127171324000;;"FB";"";"";1001;12345;${year}0101;4;${year}0101;${year}1231;"FastBill";"";1;0;0;"EUR";;"";;;"";;;"";`,
      "Umsatz;Soll-/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basisumsatz;WKZ Basisumsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext",
      ...rows,
      "",
    ].join("\r\n"),
  );
const buchung = (betrag: string, datum: string, nummer: string, text: string) => `${betrag};"S";"EUR";;;;1200;8400;;${datum};"${nummer}";;;"${text}"`;

/** Exportseite mit Formular und einem Token je Aufruf */
const exportPage = (token: string) => `<!DOCTYPE html><html><head><title>Import &amp; Export</title>
<script>var CSRF_Token = '${token}';</script></head><body>
<form action="${ACTION}" method="post">
<input type="text" name="datev_client_number" value="12345"><input type="text" name="datev_consultant_number" value="1001">
<input type="hidden" name="bankAccountId" value="77"><input type="text" id="DatevFormatExport_start" name="start" value="">
</form></body></html>`;
const errorPage = (token: string) =>
  `<!DOCTYPE html><html><head><title>FastBill</title><script>var CSRF_Token = '${token}';</script></head><body><h1>Export fehlgeschlagen</h1></body></html>`;

/**
 * DOMParser für das Skript, nur so weit, wie es die Exportseite liest: Formular über das Startfeld, dessen Felder und
 * Adresse, die Überschrift einer Fehlerseite. Node hat keinen DOMParser.
 */
class FakeDomParser {
  parseFromString(html: string) {
    const find = (pattern: RegExp) => pattern.exec(html)?.[1];
    const form = {
      getAttribute: (name: string) => find(new RegExp(`<form[^>]*${name}="([^"]*)"`)) ?? null,
      elements: { namedItem: (name: string) => ({ value: find(new RegExp(`name="${name}" value="([^"]*)"`)) ?? "" }) },
    };
    const heading = find(/<h1>([^<]*)<\/h1>/);
    return {
      getElementById: (id: string) => (html.includes(`id="${id}"`) ? { form } : null),
      querySelectorAll: () => [],
      querySelector: () => (heading ? { textContent: heading } : null),
      title: find(/<title>([^<]*)<\/title>/) ?? "",
    };
  }
}

type Answer = () => Response;
const datei = (name: string, bytes: Uint8Array<ArrayBuffer>) =>
  new Response(bytes, { headers: { "content-type": "text/csv", "content-disposition": `attachment; filename="${name}"` } });
const html = (text: string) => new Response(text, { headers: { "content-type": "text/html; charset=UTF-8" } });

/** Nachgebautes my.fastbill.com: GET liefert die Exportseite, POST je Jahr der Reihe nach die Antworten aus `years` */
function fakeFastbill(years: Record<number, Answer[]>, page: (token: string) => Response = (token) => html(exportPage(token))) {
  const tries = new Map<number, number>();
  const posts: Record<string, string>[] = [];
  const gets: string[] = [];
  let loads = 0;
  const fetch = async (input: URL | string, init?: RequestInit): Promise<Response> => {
    expect(init?.credentials).toBe("same-origin");
    if (init?.method !== "POST") {
      gets.push(String(input));
      loads += 1;
      return page(`token-${loads}`);
    }
    expect(String(input)).toBe(`https://my.fastbill.com/${ACTION}`);
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    posts.push(body);
    const year = Number(body.start!.slice(-4));
    const attempt = tries.get(year) ?? 0;
    tries.set(year, attempt + 1);
    const answers = years[year]!;
    return answers[Math.min(attempt, answers.length - 1)]!();
  };
  return { fetch, posts, gets };
}

/** Führt das Skript mit eingesetzten Jahren aus wie in der Konsole; gibt Downloads, Wartezeiten und Meldungen zurück */
async function runScript(
  years: number[] | null,
  fetchFn: ReturnType<typeof fakeFastbill>["fetch"],
  hostname = "my.fastbill.com",
  modalDialog = false,
  href = EXPORT_PAGE,
) {
  expect(SCRIPT).toMatch(YEARS_MARKER);
  const withYears = years ? SCRIPT.replace(YEARS_MARKER, JSON.stringify(years)) : SCRIPT;
  // Das Skript wartet nicht auf seinen Ablauf; zurückgegeben wird er, damit der Test ihn abwarten kann
  const source = withYears.replace("(async (JAHRE) =>", "return (async (JAHRE) =>");
  expect(source).not.toBe(withYears);
  const browser = fakeBrowser({ modalDialog });
  const logs: string[] = [];
  const errors: string[] = [];
  const logger = { log: (...args: unknown[]) => logs.push(args.slice(1).join(" ")), warn: () => {}, error: (text: string) => errors.push(text) };
  const location = { hostname, href };
  await runInConsole(source, { ...browser.globals, location, fetch: fetchFn, console: logger, DOMParser: FakeDomParser });
  return { downloads: await browser.downloads(), waits: browser.waits, logs, errors };
}

const unzip = (bytes: Uint8Array) => {
  const entries = unzipSync(bytes);
  return { files: Object.keys(entries).sort(), entries, manifest: JSON.parse(new TextDecoder().decode(entries["manifest.json"])) };
};

describe.skipIf(!testDatabaseUrl)("Browser-Skript für die DATEV-Buchungsstapel aus FastBill (Postgres)", () => {
  let datev: typeof import("./fastbill-datev.ts");
  let uploads: typeof import("./archiv-upload.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  /** Eine Datei durch „Ins Archiv legen“ */
  const single = (file: { bytes: Uint8Array; filename: string; kind: "sonstiges" | "datev"; year: number | null; note: string }) =>
    uploads.archiveUploads(actor, [new File([new Uint8Array(file.bytes)], file.filename)], file);

  beforeAll(async () => {
    sql = await setupTestDb();
    datev = await import("./fastbill-datev.ts");
    uploads = await import("./archiv-upload.ts");
  }, 30_000);

  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
    });
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, fastbill_receipts cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("holt jedes Jahr mit eigenem Token, wiederholt bei einer Fehlerseite und packt Stapel, Manifest und Fehlerseite in eine ZIP; der Upload legt die Stapel ab", async () => {
    const stack2012 = stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH"), buchung("59,50", "0205", "RE-2012-002", "Muster AG")]);
    const stack2013 = stapel(2013, [buchung("238,00", "1507", "RE-2013-001", "Beispiel GmbH")]);
    const fastbill = fakeFastbill({
      2011: [() => datei("EXTF_20110101-20111231_FastBill.csv", stapel(2011, []))],
      2012: [() => datei("EXTF_20120101-20121231_FastBill.csv", stack2012)],
      2013: [() => html(errorPage("geheim-1")), () => datei("EXTF_20130101-20131231_FastBill.csv", stack2013)],
      2014: [() => html(errorPage("geheim-2"))],
    });
    const { downloads, waits, logs, errors } = await runScript([2011, 2012, 2013, 2014], fastbill.fetch);

    // Je Versuch die Seite neu geladen, ihr Token und die Felder des Formulars mitgeschickt, das ganze Jahr
    expect(fastbill.posts.map((p) => [p.start, p.end, p.CSRF_Token])).toEqual([
      ["01.01.2011", "31.12.2011", "token-1"],
      ["01.01.2012", "31.12.2012", "token-2"],
      ["01.01.2013", "31.12.2013", "token-3"],
      ["01.01.2013", "31.12.2013", "token-4"],
      ["01.01.2014", "31.12.2014", "token-5"],
      ["01.01.2014", "31.12.2014", "token-6"],
      ["01.01.2014", "31.12.2014", "token-7"],
    ]);
    expect(fastbill.posts[0]).toMatchObject({ datev_client_number: "12345", datev_consultant_number: "1001", bankAccountId: "77", allocationTypes: "all" });
    expect(waits).toEqual([1000, 1000, 5000, 1000, 5000, 15000, 1000, 60_000]);
    expect(logs).toContain("2011: keine Buchungen");
    expect(errors).toContain("[Haben-FastBill-DATEV] Fehlgeschlagen: 2014. Nach dem Hochladen das Skript in Haben neu kopieren.");

    expect(downloads.map((d) => d.name)).toEqual([expect.stringMatching(/^fastbill-datev-\d{4}-\d{2}-\d{2}\.zip$/)]);
    const zip = unzip(downloads[0]!.bytes);
    // Die Fehlerseite selbst bleibt draußen, nur ihre Meldung steht im Manifest: Sie trüge Token und Sitzung der Seite in die Datei
    expect(zip.files).toEqual(["EXTF_20120101-20121231_FastBill.csv", "EXTF_20130101-20131231_FastBill.csv", "manifest.json"]);
    expect(zip.entries["EXTF_20120101-20121231_FastBill.csv"]).toEqual(stack2012);
    // Datum des ersten Eintrags im Kopf (MS-DOS, Jahre ab 1980): der Tag des Laufs, nicht leer
    const dosDate = new DataView(downloads[0]!.bytes.buffer, downloads[0]!.bytes.byteOffset).getUint16(12, true);
    expect((dosDate >> 9) + 1980).toBeGreaterThanOrEqual(2026);
    expect(zip.manifest).toEqual({
      format: "haben-fastbill-datev",
      version: 1,
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      jahre: [
        { jahr: 2011, buchungen: 0 },
        { jahr: 2012, datei: "EXTF_20120101-20121231_FastBill.csv", buchungen: 2 },
        { jahr: 2013, datei: "EXTF_20130101-20131231_FastBill.csv", buchungen: 1 },
        { jahr: 2014, fehler: "keine Datei erhalten (HTTP 200), FastBill meldet: „Export fehlgeschlagen“" },
      ],
    });

    // Die ZIP geht durch „Ins Archiv legen“; Art und Jahr aus dem Formular gelten für sie nicht
    const zipName = downloads[0]!.name;
    const upload = { bytes: downloads[0]!.bytes, filename: zipName, kind: "sonstiges" as const, year: 2020, note: "" };
    expect(await single(upload)).toEqual([
      { filename: "EXTF_20120101-20121231_FastBill.csv", bookings: 2, warnings: [] },
      { filename: "EXTF_20130101-20131231_FastBill.csv", bookings: 1, warnings: [] },
      { filename: zipName, notice: `${zipName}: ohne Buchungen in FastBill: 2011.` },
      {
        filename: zipName,
        error: `${zipName}: 2014: keine Datei erhalten (HTTP 200), FastBill meldet: „Export fehlgeschlagen“. Kopiere das Skript neu, es holt dann nur die fehlenden Jahre.`,
      },
    ]);
    const files =
      await sql`select kind, year, filename, note, (select count(*)::int from datev_bookings b where b.file_id = f.id) as bookings from archive_files f order by year`;
    expect(files.map((f) => [f.kind, f.year, f.filename, f.note, f.bookings])).toEqual([
      ["datev", 2012, "EXTF_20120101-20121231_FastBill.csv", "FastBill, Skript für den DATEV-Export", 2],
      ["datev", 2013, "EXTF_20130101-20131231_FastBill.csv", "FastBill, Skript für den DATEV-Export", 1],
    ]);
  });

  it("nennt einen schon übernommenen Zeitraum und legt die übrigen Stapel trotzdem ab", async () => {
    const archive = await import("./archive.ts");
    await archive.addArchiveFile(actor, {
      // Die Prüfung vergleicht die Tage der Buchungen: Dieser Stapel reicht vom ersten bis zum letzten Tag des Jahres
      bytes: stapel(2012, [buchung("10,00", "0101", "ALT-1", "Von Hand hochgeladen"), buchung("20,00", "3112", "ALT-2", "Von Hand hochgeladen")]),
      filename: "EXTF_2012_von_Hand.csv",
      kind: "datev",
      year: null,
    });
    const zip = zipSync({
      "manifest.json": new TextEncoder().encode(
        JSON.stringify({
          format: "haben-fastbill-datev",
          version: 1,
          createdAt: "2026-11-30T10:00:00.000Z",
          jahre: [
            { jahr: 2012, datei: "EXTF_2012.csv", buchungen: 1 },
            { jahr: 2013, datei: "EXTF_2013.csv", buchungen: 1 },
            { jahr: 2014, datei: "EXTF_2014.csv", buchungen: 1 },
          ],
        }),
      ),
      "EXTF_2012.csv": stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]),
      "EXTF_2013.csv": stapel(2013, [buchung("238,00", "1507", "RE-2013-001", "Beispiel GmbH")]),
    });
    const result = await datev.uploadFastbillDatev(actor, zip);
    expect(result.archived).toEqual([{ filename: "EXTF_2013.csv", year: 2013, bookings: 1, warnings: [] }]);
    expect(result.rejected).toEqual([
      "EXTF_2012.csv: Der Zeitraum 2012-03-14 bis 2012-03-14 überschneidet sich mit EXTF_2012_von_Hand.csv (2012-01-01 bis 2012-12-31). Jeder Zeitraum darf nur einmal übernommen werden.",
      "EXTF_2014.csv: fehlt im ZIP.",
    ]);
  });

  it("legt eine andere ZIP wie bisher unverändert ab und lehnt ein unvollständiges Manifest des Skripts ab", async () => {
    const csv = stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]);
    // Etwa ein Export mit eigenem Manifest, als „Sonstiges“ abgelegt
    const fremd = zipSync({ "manifest.json": new TextEncoder().encode(JSON.stringify({ format: "haben-fastbill-belege", version: 1 })), "EXTF_2012.csv": csv });
    expect(await single({ bytes: fremd, filename: "export.zip", kind: "sonstiges", year: 2012, note: "" })).toEqual([
      { filename: "export.zip", bookings: 0, warnings: [] },
    ]);
    const kaputt = zipSync({ "manifest.json": new TextEncoder().encode(JSON.stringify({ format: "haben-fastbill-datev", version: 1 })), "EXTF_2012.csv": csv });
    expect(await single({ bytes: kaputt, filename: "fastbill-datev.zip", kind: "datev", year: null, note: "" })).toEqual([
      {
        filename: "fastbill-datev.zip",
        error: "Das ZIP stammt nicht aus dem Skript für den DATEV-Export aus FastBill (manifest.json fehlt oder passt nicht).",
      },
    ]);
    const files = await sql`select kind, year, filename from archive_files`;
    expect(files.map((f) => [f.kind, f.year, f.filename])).toEqual([["sonstiges", 2012, "export.zip"]]);
  });

  it("liest beim Erkennen höchstens 1 MiB, auch bei mehreren Einträgen mit demselben Namen", () => {
    const manifest = new TextEncoder().encode(JSON.stringify({ format: "haben-fastbill-datev" }).padEnd(600 * 1024));
    expect(datev.isFastbillDatevZip(zipSync({ "manifest.json": manifest }))).toBe(true);
    const doppelt = Buffer.from(zipSync({ "manifest.json": manifest, "manifest.jso_": manifest }));
    for (let at = doppelt.indexOf("jso_"); at >= 0; at = doppelt.indexOf("jso_")) doppelt.write("json", at);
    expect(datev.isFastbillDatevZip(new Uint8Array(doppelt))).toBe(false);
  });

  it("nennt einen Dateinamen, der kein Eintrag der ZIP ist, als fehlend, auch wenn er wie eine Eigenschaft jedes Objekts heißt", async () => {
    const zip = zipSync({
      "manifest.json": new TextEncoder().encode(
        JSON.stringify({ format: "haben-fastbill-datev", version: 1, jahre: [{ jahr: 2012, datei: "constructor", buchungen: 1 }] }),
      ),
    });
    expect(await single({ bytes: zip, filename: "fastbill-datev.zip", kind: "datev", year: null, note: "" })).toEqual([
      { filename: "fastbill-datev.zip", error: "constructor: fehlt im ZIP." },
    ]);
  });

  it("setzt die Jahre mit Daten aus FastBill ein, ohne die mit Buchungsstapel; ohne FastBill keine", async () => {
    expect(await datev.fastbillDatevYears()).toEqual([]);
    const [run] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'fastbill') returning id`;
    for (const [id, date] of [
      ["fastbill/invoice/1", "2012-03-14"],
      ["fastbill/invoice/2", "2013-07-15"],
      ["fastbill/expense/3", "2015-02-01"],
    ] as const) {
      await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, date, status, net, tax, gross, taxes, categories, raw)
        values (${id}, 'fastbill', ${run!.id}, 'invoice', 'einnahme', ${date}, 'paid', 10000, 1900, 11900, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
    }
    // Eine Ausgabe, die noch auf ihren Beleg wartet, zählt mit; ein anderes Programm nicht
    await sql`insert into fastbill_receipts (expense_id, status, date, gross) values ('8101', 'wartet', '2017-05-02', 595)`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, date, status, net, tax, gross, taxes, categories, raw)
      values ('sev/1', 'sevdesk', ${run!.id}, 'invoice', 'einnahme', '2019-01-10', 'paid', 100, 19, 119, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`;
    const archive = await import("./archive.ts");
    await archive.addArchiveFile(actor, {
      bytes: stapel(2013, [buchung("238,00", "1507", "RE-2013-001", "Beispiel GmbH")]),
      filename: "EXTF_2013.csv",
      kind: "datev",
      year: null,
    });
    // Erledigt ist ein Jahr nur mit einem Buchungsstapel, nicht mit irgendeiner Datei aus dem Jahr
    await archive.addArchiveFile(actor, { bytes: new TextEncoder().encode("%PDF-1.4\n%%EOF\n"), filename: "auszug-2015.pdf", kind: "kontoauszug", year: 2015 });

    expect(await datev.fastbillDatevYears()).toEqual([2012, 2015, 2017]);
  });

  it("bricht außerhalb von my.fastbill.com und ohne eingesetzte Jahre ab, ohne etwas abzurufen", async () => {
    const fastbill = fakeFastbill({ 2012: [() => datei("EXTF.csv", stapel(2012, []))] });
    await expect(runScript([2012], fastbill.fetch, "app.lexware.de")).rejects.toThrow("Bitte in my.fastbill.com ausführen, angemeldet; die Seite ist egal.");
    await expect(runScript(null, fastbill.fetch)).rejects.toThrow(
      "Die Liste der Jahre ist leer. Kopiere das Skript in Haben über „Skript kopieren“, nicht aus der Datei.",
    );
    expect(fastbill.posts).toEqual([]);
  });

  it("wiederholt, wenn die Exportseite kurz nicht lädt, und hält gleichnamige Stapel auseinander", async () => {
    const fastbill = fakeFastbill(
      {
        2012: [() => datei("EXTF_Buchungsstapel.csv", stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]))],
        2013: [() => datei("EXTF_Buchungsstapel.csv", stapel(2013, [buchung("238,00", "1507", "RE-2013-001", "Beispiel GmbH")]))],
      },
      (token) => {
        // Beim zweiten Laden eine Fehlerseite, beim dritten reißt die Verbindung ab: kein Grund, alles abzubrechen
        if (token === "token-2") return new Response("<h1>Service Unavailable</h1>", { status: 503, headers: { "content-type": "text/html" } });
        if (token === "token-3") throw new TypeError("Failed to fetch");
        return html(exportPage(token));
      },
    );
    const { downloads, waits, errors } = await runScript([2012, 2013], fastbill.fetch);
    expect(errors).toEqual([]);
    expect(fastbill.posts.map((p) => [p.start, p.CSRF_Token])).toEqual([
      ["01.01.2012", "token-1"],
      ["01.01.2013", "token-4"],
    ]);
    expect(waits).toEqual([1000, 5000, 15_000, 1000, 60_000]);
    const zip = unzip(downloads[0]!.bytes);
    expect(zip.files).toEqual(["2013_EXTF_Buchungsstapel.csv", "EXTF_Buchungsstapel.csv", "manifest.json"]);
    expect(zip.manifest.jahre).toEqual([
      { jahr: 2012, datei: "EXTF_Buchungsstapel.csv", buchungen: 1 },
      { jahr: 2013, datei: "2013_EXTF_Buchungsstapel.csv", buchungen: 1 },
    ]);
  });

  it("bricht ab, wenn die Exportseite fehlt, und lädt herunter, was bis dahin da ist", async () => {
    let loads = 0;
    const fastbill = fakeFastbill(
      { 2012: [() => datei("EXTF_2012.csv", stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]))] },
      (token) => {
        loads += 1;
        // Ab dem zweiten Laden zeigt FastBill eine andere Seite, etwa nach dem Abmelden die Übersicht ohne Formular
        return html(loads === 1 ? exportPage(token) : "<!DOCTYPE html><title>Übersicht</title>");
      },
    );
    const { downloads, errors } = await runScript([2012, 2013, 2014], fastbill.fetch);
    expect(errors).toContain(
      "[Haben-FastBill-DATEV] Abgebrochen bei 2013: Auf der Seite „Buchungen im DATEV-Format“ fehlen Formular oder Token. Bist du noch angemeldet? Sonst hat FastBill die Seite geändert.",
    );
    expect(fastbill.posts.map((p) => p.start)).toEqual(["01.01.2012"]);
    expect(unzip(downloads[0]!.bytes).manifest.jahre).toEqual([{ jahr: 2012, datei: "EXTF_2012.csv", buchungen: 1 }]);
  });

  it("lädt die Exportseite über ihre feste Adresse, auf welcher Seite von FastBill das Skript auch läuft", async () => {
    const fastbill = fakeFastbill({ 2012: [() => datei("EXTF_2012.csv", stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]))] });
    const { downloads } = await runScript([2012], fastbill.fetch, "my.fastbill.com", false, "https://my.fastbill.com/index.php?s=Dashboard");
    expect(fastbill.gets).toEqual([EXPORT_PAGE]);
    expect(downloads).toHaveLength(1);
  });

  it("lädt auch herunter, wenn der Dialog „DATEV Export anfordern“ noch offen ist", async () => {
    // Die Anleitung führt auf die Seite mit offenem Dialog; jQuery UI verwirft dort am Dokument jeden Klick von außerhalb
    const fastbill = fakeFastbill({ 2012: [() => datei("EXTF_2012.csv", stapel(2012, [buchung("119,00", "1403", "RE-2012-001", "Beispiel GmbH")]))] });
    const { downloads } = await runScript([2012], fastbill.fetch, "my.fastbill.com", true);
    expect(downloads.map((d) => d.name)).toEqual([expect.stringMatching(/^fastbill-datev-\d{4}-\d{2}-\d{2}\.zip$/)]);
  });

  it("bricht ab, wenn FastBill auf die Anmeldung umleitet, ohne es noch einmal zu versuchen", async () => {
    // Mit redirect: "manual" endet eine Umleitung als Antwort vom Typ opaqueredirect, die sich nicht nachbauen lässt
    const umleitung = { type: "opaqueredirect", ok: false, status: 0 } as unknown as Response;
    const fastbill = fakeFastbill({}, () => umleitung);
    const { downloads, waits, errors } = await runScript([2012, 2013], fastbill.fetch);
    expect(errors).toEqual([
      "[Haben-FastBill-DATEV] Abgebrochen bei 2012: Die Anmeldung bei FastBill ist abgelaufen. Neu anmelden und das Skript in Haben neu kopieren.",
    ]);
    expect(waits).toEqual([]);
    expect(downloads).toEqual([]);
  });
});
