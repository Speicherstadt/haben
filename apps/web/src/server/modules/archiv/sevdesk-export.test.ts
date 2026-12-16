import { strToU8 } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { beleglinkZip20, fileNamesOf, fixture, innerZip, zip } from "../../../../../../packages/import/src/sevdesk/export/testzip.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Lauf mit der Export-ZIP von sevDesk (#1105), nachgebaut aus dem Auszug der Testdaten 2.0 (test-fixtures/sevdesk):
 * Rechnung (8400 H), Ausgabebeleg (4985 S, BU 9) und ein Darlehen ohne Beleglink. Für SKR04 dieselben Zeilen mit
 * 4400, 6300 und 3150. Belegdateien sind erfundene PDFs aus testzip.ts.
 */

type Kontenrahmen = "SKR03" | "SKR04";
const KONTEN: Record<Kontenrahmen, { erloes: string; aufwand: string; darlehen: string }> = {
  SKR03: { erloes: "8400", aufwand: "4985", darlehen: "0630" },
  SKR04: { erloes: "4400", aufwand: "6300", darlehen: "3150" },
};
const STAPEL = "EXTF_Buchungsstapel_20240101_20241231.csv";
const [kopf, spalten, rechnung, ausgabe] = new TextDecoder().decode(fixture("buchhaltung-2.0/extf-buchungsstapel-auszug.csv")).split("\n") as string[];

function stapel(kontenrahmen: Kontenrahmen): Uint8Array {
  const { erloes, aufwand, darlehen } = KONTEN[kontenrahmen];
  // Darlehen erhalten: Kreditor im Soll, Darlehenskonto im Haben, Netto in Beleginfo, ohne Beleglink
  const darlehenZeile = ausgabe!
    .replace(/"BEDI ""[^"]+"""/, "")
    .replace(/^100,00;"H"/, '500,00;"S"')
    .replace(";70002;4985;9;", `;70002;${darlehen};;`)
    .replace(";1111111111111111112;", ";DL-1;")
    .replace(";84,03;", ";500,00;")
    .replace(";15,97;", ";;");
  const zeilen = [rechnung!, ausgabe!, darlehenZeile].map((z) => z.replace(";8400;", `;${erloes};`).replace(";4985;", `;${aufwand};`));
  return strToU8([kopf, spalten, ...zeilen].join("\n"));
}

/** `ohne`: Belegdateien, die in der inneren ZIP fehlen */
function exportZip(kontenrahmen: Kontenrahmen, ohne: string[] = [], stapelBytes = stapel(kontenrahmen)): Uint8Array {
  return zip({
    [STAPEL]: stapelBytes,
    "EXTF_GP_Stamm_20240101_20241231.csv": fixture("buchhaltung-2.0/extf-gp-stamm.csv"),
    "DATEV_Rechnungsausgang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang.xml"), ohne),
    "DATEV_Rechnungseingang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungseingang.xml")),
  });
}

const NAME = "BITTE-ENTPACKEN_Buchungsstapel_und_Belegbilder_1_1_20240101_bis_20241231.zip";

describe.skipIf(!testDatabaseUrl)("sevDesk ohne API: Export-ZIP übernehmen (Postgres)", () => {
  let sev: typeof import("./sevdesk-export.ts");
  let archive: typeof import("./archive.ts");
  let lex: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-umsatzsteuer.ts") & typeof import("./umzug-belege.ts");
  let open: typeof import("./legacy-open.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    sev = await import("./sevdesk-export.ts");
    archive = await import("./archive.ts");
    lex = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-umsatzsteuer.ts")), ...(await import("./umzug-belege.ts")) };
    open = await import("./legacy-open.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function company(kontenrahmen: Kontenrahmen = "SKR03", versteuerung: "ist" | "soll" = "soll") {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
    });
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, 'einzelunternehmen')`;
  }

  const counts = async () =>
    (
      await sql`select (select count(*)::int from lexoffice_vouchers where source = 'sevdesk-export') as vouchers,
        (select count(*)::int from lexoffice_voucher_files) as files,
        (select count(*)::int from archive_files) as archived,
        (select count(*)::int from datev_bookings) as bookings`
    )[0];

  async function run(bytes: Uint8Array) {
    await sev.analyseSevdeskExport(bytes, NAME);
    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    return (await sev.sevdeskExportImportStatus(id))!;
  }

  beforeEach(() => company());

  it("analysiert, ohne etwas anzulegen", async () => {
    const analysis = await sev.analyseSevdeskExport(exportZip("SKR03"), NAME);
    expect(analysis).toMatchObject({ years: [2024], bookings: 3, vouchers: 3, withFile: 2, withoutImage: 1, otherAccounts: 1, zipArchived: false });
    expect(analysis.stacks).toEqual([{ name: STAPEL, from: "2024-01-15", to: "2024-01-15", state: "neu" }]);
    expect(await counts()).toEqual({ vouchers: 0, files: 0, archived: 0, bookings: 0 });
  });

  it.each(["soll", "ist"] as const)("unterscheidet fehlendes Belegbild von fehlender ZIP-Datei (%s)", async (versteuerung) => {
    await company("SKR03", versteuerung);
    const { bytes, fehlendeDatei } = beleglinkZip20();

    const analysis = await sev.analyseSevdeskExport(bytes, NAME);
    expect(analysis).toMatchObject({ withoutImage: 1, missingFile: 1 });
    expect(analysis.withFile + analysis.withoutImage + analysis.missingFile).toBe(analysis.vouchers);
    expect(analysis.hints).toContainEqual(expect.stringContaining(fehlendeDatei));

    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))?.status).toBe("fertig");
    const ohneBild = "00000000-0000-0000-0000-000000000009";
    const fehlend = "00000000-0000-0000-0000-000000000005";
    const rows = await sql`select id, raw from lexoffice_vouchers where raw->>'guid' in (${ohneBild}, ${fehlend}) order by raw->>'guid'`;
    expect(rows.map(({ raw }) => raw)).toEqual([
      expect.objectContaining({ guid: fehlend, ohneBelegbild: false, dateiFehlt: true }),
      expect.objectContaining({ guid: ohneBild, ohneBelegbild: true, dateiFehlt: false }),
    ]);
    const year = (await lex.reconciliation()).years.find((year) => year.year === 2026);
    const check = year?.checks.find((check) => check.label === "Belege aus dem sevDesk-Export übernommen");
    expect(check?.detail).toContain("1 ohne Belegbild im Export, 1 Datei fehlt im Export");
    const offen = await lex.listLegacyVouchers({ year: 2026, direction: "alle", search: "", ohneDatei: true });
    expect(offen.map(({ id }) => id)).toEqual([rows[0]!.id]);
  });

  it("hält Beleglinks mit nicht prüfbarer Dateiliste im Archivfilter offen", async () => {
    const bytes = zip({
      "EXTF_Buchungsstapel_2026.csv": fixture("buchhaltung-2.0/extf-buchungsstapel-beleglink.csv"),
      "DATEV_Rechnungsausgang_2026.zip": zip({ "beleg.pdf": strToU8("%PDF-1.4") }),
      "DATEV_Rechnungseingang_2026.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungseingang-beleglink.xml")),
    });
    const analysis = await sev.analyseSevdeskExport(bytes, NAME);
    expect(analysis.hints).toContainEqual(expect.stringContaining("document.xml fehlt"));
    expect(analysis.withoutImage).toBe(0);
    expect(analysis.missingFile).toBe(analysis.vouchers - analysis.withFile);

    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))?.status).toBe("fertig");
    const [row] = await sql`select id, raw from lexoffice_vouchers where raw->>'guid' = '00000000-0000-0000-0000-000000000009'`;
    expect(row!.raw).toMatchObject({ ohneBelegbild: false, dateiFehlt: true });
    const offen = await lex.listLegacyVouchers({ year: 2026, direction: "alle", search: "", ohneDatei: true });
    expect(offen.map(({ id }) => id)).toContain(row!.id);
    const year = (await lex.reconciliation()).years.find((year) => year.year === 2026);
    expect(year?.checks.find((check) => check.label === "Jeder Beleg hat eine Datei")?.ok).toBe(false);
  });

  it("ordnet bereits importierte Belege anhand des gespeicherten XML-Dateinamens ein", async () => {
    const [imp] =
      await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk-export') returning id`;
    // Alte Importe haben für beide Belege dateiFehlt gesetzt und den Dateinamen aus document.xml gespeichert.
    await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('sevdesk-export/alt1', ${imp!.id}, 'sevdesk-export', 'salesinvoice', 'einnahme', 'ALT-1', '2024-01-15', 'unchecked', 'Kunde', 100, 0, 100, '[]', '[]', '{"ohneBelegbild":false,"dateiFehlt":true,"fileName":null}'),
        ('sevdesk-export/alt2', ${imp!.id}, 'sevdesk-export', 'salesinvoice', 'einnahme', 'ALT-2', '2024-01-15', 'unchecked', 'Kunde', 100, 0, 100, '[]', '[]', '{"ohneBelegbild":false,"dateiFehlt":true,"fileName":"beleg.pdf"}')`;
    const year = (await lex.reconciliation()).years.find((year) => year.year === 2024);
    const check = year?.checks.find((check) => check.label === "Belege aus dem sevDesk-Export übernommen");
    expect(check?.detail).toContain("1 ohne Belegbild im Export, 1 Datei fehlt im Export");
    const filter = { year: 2024, direction: "alle", search: "" } as const;
    expect((await lex.listLegacyVouchers({ ...filter, ohneDatei: true })).map(({ number }) => number)).toEqual(["ALT-2"]);
    expect((await lex.listLegacyVouchers({ ...filter, ohneDatei: false })).map(({ number }) => number)).toEqual(["ALT-1", "ALT-2"]);
  });

  it("lehnt eine fremde ZIP mit Grund ab und legt nichts an", async () => {
    const fremd = zip({ "Belege.zip": zip({ "a.pdf": strToU8("%PDF-1.4") }), "readme.txt": strToU8("x") });
    await expect(sev.analyseSevdeskExport(fremd, "fremd.zip")).rejects.toThrow(/Buchungsdaten & Belegbilder/);
    await expect(sev.startSevdeskExportImport(actor, { wait: true })).rejects.toThrow("Zuerst den Export hochladen.");
    expect(await counts()).toMatchObject({ vouchers: 0 });
  });

  it("übernimmt ZIP, Stapel und je Beleg einen Archivbeleg mit Datei; ein zweiter Upload legt nichts doppelt an", async () => {
    const bytes = exportZip("SKR03");
    const first = await run(bytes);
    expect(first.status).toBe("fertig");
    expect(first.progress).toMatchObject({ imported: 3, skipped: 0, files: 2, failed: [] });
    expect(await counts()).toEqual({ vouchers: 3, files: 2, archived: 2, bookings: 3 });
    const files = await sql`select kind, sha256, size from archive_files order by kind`;
    expect(files.map((f) => f.kind)).toEqual(["datev", "sonstiges"]);
    // Die ZIP liegt byte-gleich im Archiv
    const zipRow = files.find((f) => f.kind === "sonstiges")!;
    expect(zipRow.size).toBe(bytes.byteLength);

    const second = await run(bytes);
    expect(second.progress).toMatchObject({ imported: 0, skipped: 3, files: 0 });
    expect(await counts()).toEqual({ vouchers: 3, files: 2, archived: 2, bookings: 3 });
  });

  it("ein späterer Upload hängt ein Belegbild an, das im ersten Export fehlte, ohne den Beleg doppelt anzulegen", async () => {
    const [rechnungsbild] = new TextDecoder().decode(fixture("buchhaltung-2.0/document-rechnungsausgang.xml")).match(/[^"]*Rechnung[^"]*\.pdf/) ?? [];
    expect(rechnungsbild).toBeTruthy();
    const ohneBild = await run(exportZip("SKR03", [rechnungsbild!]));
    expect(ohneBild.sevdeskExport).toMatchObject({ missingFile: 1 });
    expect(await counts()).toMatchObject({ vouchers: 3, files: 1 });
    const [row] = await sql`select raw from lexoffice_vouchers where number = 'XX-1111111111'`;
    expect(row!.raw).toMatchObject({ dateiFehlt: true });
    const mitBild = await run(exportZip("SKR03"));
    expect(mitBild.progress).toMatchObject({ imported: 0, skipped: 3, files: 1 });
    expect(await counts()).toMatchObject({ vouchers: 3, files: 2, bookings: 3 });
  });

  it("früherer Weg: ZIP als Sonstiges und Stapel als DATEV-Buchungsstapel schon im Archiv, keine Doppelung", async () => {
    const bytes = exportZip("SKR03");
    await archive.addArchiveFile(actor, { bytes, filename: NAME, kind: "sonstiges", year: 2024 });
    await archive.addArchiveFile(actor, { bytes: stapel("SKR03"), filename: STAPEL, kind: "datev", year: 2024 });
    const analysis = await sev.analyseSevdeskExport(bytes, NAME);
    expect(analysis).toMatchObject({ zipArchived: true, stacks: [{ state: "vorhanden" }] });
    await sev.startSevdeskExportImport(actor, { wait: true });
    expect(await counts()).toEqual({ vouchers: 3, files: 2, archived: 2, bookings: 3 });
  });

  it("anderer Stapel im selben Zeitraum: der Stapel aus der ZIP kommt nicht dazu", async () => {
    const anders = new TextEncoder().encode(new TextDecoder().decode(stapel("SKR03")).replace(";DL-1;", ";DL-2;"));
    await archive.addArchiveFile(actor, { bytes: anders, filename: "EXTF_Buchungsstapel_eigen.csv", kind: "datev", year: 2024 });
    const result = await run(exportZip("SKR03"));
    expect(result.sevdeskExport).toMatchObject({ stacks: [{ state: "zeitraum", other: "EXTF_Buchungsstapel_eigen.csv" }] });
    expect(result.sevdeskExport!.note).toContain("nicht angelegt");
    expect(await counts()).toEqual({ vouchers: 3, files: 2, archived: 2, bookings: 3 });
  });

  it("Fremdwährung ohne Euro-Betrag in Beleginfo: kein Archivbeleg mit dem Fremdbetrag als Euro, sondern ein Fehler mit Grund", async () => {
    const usd = rechnung!
      .replace(/^100,00;"H";"EUR"/, '106,00;"H";"USD"')
      .replace(";84,03;", ";;")
      .replace(";15,97;", ";;");
    const bytes = zip({
      [STAPEL]: strToU8([kopf, spalten, usd, ausgabe!].join("\n")),
      "DATEV_Rechnungsausgang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang.xml")),
      "DATEV_Rechnungseingang_20240101_20241231.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungseingang.xml")),
    });
    const result = await run(bytes);
    const stored = await sql`select gross, currency from lexoffice_vouchers where raw->>'currency' = 'USD'`;
    expect(stored).toEqual([]);
    expect(result.progress.failed).toEqual([expect.objectContaining({ number: "XX-1111111111", message: expect.stringMatching(/USD/) })]);
    expect(result.progress).toMatchObject({ imported: 1 });
  });

  it("ein Jahr mit Belegen aus der API bekommt keine Belege aus dem Export", async () => {
    const [imp] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk') returning id`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      values ('invoice/1', ${imp!.id}, 'sevdesk', 'invoice', 'einnahme', 'RE-1', '2024-03-01', 'paid', 'Kunde', 100, 19, 119, '[]'::jsonb, '[]'::jsonb, null, '{}'::jsonb)`;
    const result = await run(exportZip("SKR03"));
    expect(result.sevdeskExport).toMatchObject({ apiYears: [2024], inApiYears: 3 });
    expect(result.progress).toMatchObject({ imported: 0, skipped: 3 });
    expect(await counts()).toMatchObject({ vouchers: 0, archived: 2, bookings: 3 });
    // Die Summen bleiben die der API-Belege; der Stapel des Exports kommt nicht noch einmal dazu
    const year = (await lex.reconciliation()).years.find((y) => y.year === 2024)!;
    expect(year.einnahmen).toMatchObject({ net: 100, tax: 19 });
  });

  async function apiBeleg(external: string, number: string, date: string, direction: "einnahme" | "ausgabe" = "einnahme", status = "paid") {
    const [imp] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk') returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values (${external}, ${imp!.id}, 'sevdesk', 'invoice', ${direction}, ${number}, ${date}, ${status}, 'Musterkunde', 8403, 1597, 10000, '[]', '[]',
              '{"document":null}'::jsonb) returning id`;
    return row!.id;
  }

  it("hängt ein DATEV-Bild nur zum passenden Datum an, korrigiert den Dateistand und wiederholt die Zuordnung nicht (#1107)", async () => {
    const number = "XX-1111111111";
    const id = await apiBeleg("Invoice/01", number, "2024-01-15");
    const anderesDatum = await apiBeleg("Invoice/02", number, "2024-02-15");
    await sql`insert into legacy_file_states (voucher_id, state, role, message, created_by)
      values (${id}, 'abruf_fehlgeschlagen', 'pdf', 'Test: Datei erwartet', ${actor})`;
    const before = await sql`select * from lexoffice_vouchers order by lexoffice_id`;
    const bytes = exportZip("SKR03");
    expect(await sev.analyseSevdeskExport(bytes, NAME)).toMatchObject({ ergaenzteApiDateien: 1 });
    expect(await counts()).toMatchObject({ files: 0 });
    const first = await run(bytes);
    expect(first.progress).toMatchObject({ imported: 0, skipped: 3, files: 1, failed: [] });
    expect(first.sevdeskExport).toMatchObject({ ergaenzteApiDateien: 1 });
    expect(await sql`select voucher_id, role from lexoffice_voucher_files`).toEqual([{ voucher_id: id, role: "datev-export" }]);
    expect(await sql`select * from lexoffice_vouchers order by lexoffice_id`).toEqual(before);
    expect(await lex.legacyVoucherDetail(id)).toMatchObject({ fileState: { status: "vollstaendig" } });
    expect(await lex.legacyVoucherDetail(anderesDatum)).toMatchObject({ files: [] });
    expect((await run(bytes)).progress).toMatchObject({ imported: 0, skipped: 3, files: 0 });
    expect(await counts()).toMatchObject({ vouchers: 0, files: 1, archived: 2, bookings: 3 });
  });

  it("meldet zwei API-Belege mit derselben Nummer und demselben Datum als mehrdeutig (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    await apiBeleg("Invoice/02", "XX-1111111111", "2024-01-15");
    const result = await run(exportZip("SKR03"));
    expect(result.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/XX-1111111111.*mehrdeutig/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 0 });
  });

  it("verwendet bei wiederkehrenden DATEV-Belegzeilen jede Monatsbuchung derselben Datei (#1107)", async () => {
    const number = "XX-1111111111";
    const januar = await apiBeleg("Invoice/01", number, "2024-01-15");
    const februar = await apiBeleg("Invoice/02", number, "2024-02-15");
    const folgemonat = rechnung!.replace(";1501;", ";1502;");
    expect(folgemonat).not.toBe(rechnung);
    const bytes = exportZip("SKR03", [], strToU8([kopf, spalten, rechnung, folgemonat].join("\n")));
    const result = await run(bytes);
    expect(result.progress).toMatchObject({ imported: 0, files: 2 });
    const files = await sql<{ voucher_id: string; sha256: string }[]>`select voucher_id, sha256 from lexoffice_voucher_files`;
    expect(files.map((file) => file.voucher_id).sort()).toEqual([januar, februar].sort());
    expect(new Set(files.map((file) => file.sha256)).size).toBe(1);
  });

  it("wendet den DATEV-Nummernvergleich an und ersetzt keine vorhandene Datei (#1107)", async () => {
    const kurz = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const id = await apiBeleg("Invoice/01", `Älteste Vorgangsnummer. ${kurz}`, "2024-01-15");
    const mitDatei = await apiBeleg("Voucher/02", "1111111111111111112", "2024-01-15", "ausgabe");
    await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${mitDatei}, 'pdf', 'vorhanden.pdf', 'application/pdf', ${"a".repeat(64)}, 10)`;
    const bytes = exportZip("SKR03", [], strToU8([kopf, spalten, rechnung!.replace("XX-1111111111", kurz), ausgabe].join("\n")));
    expect((await run(bytes)).progress).toMatchObject({ imported: 0, files: 1 });
    expect(await sql`select voucher_id, role from lexoffice_voucher_files`).toEqual(
      expect.arrayContaining([
        { voucher_id: id, role: "datev-export" },
        { voucher_id: mitDatei, role: "pdf" },
      ]),
    );
    expect(await counts()).toMatchObject({ vouchers: 0, files: 2 });
  });

  it("lässt bei zwei Bildreferenzen für dieselbe Nummer und dasselbe Datum den API-Beleg offen (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    const konkurrierend = ausgabe!.replace(";1111111111111111112;", ";XX-1111111111;");
    expect(konkurrierend).not.toBe(ausgabe);
    const bytes = exportZip("SKR03", [], strToU8([kopf, spalten, rechnung, konkurrierend].join("\n")));
    const result = await run(bytes);
    expect(result.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/XX-1111111111.*mehrdeutig/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 0 });
  });

  it("meldet ein Bild mit verschiedenen Nummern am selben Datum als mehrdeutig (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    await apiBeleg("Invoice/02", "XX-1111111112", "2024-01-15");
    const zweiteNummer = rechnung!.replace("XX-1111111111", "XX-1111111112");
    const bytes = exportZip("SKR03", [], strToU8([kopf, spalten, rechnung, zweiteNummer].join("\n")));
    const result = await run(bytes);
    expect(result.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/XX-1111111111.*mehrdeutig/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 0 });
  });

  it("hängt Bilder einer doppelt vergebenen GUID im Export nicht an API-Belege (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    const xml = fixture("buchhaltung-2.0/document-rechnungsausgang.xml");
    const bytes = zip({
      [STAPEL]: strToU8([kopf, spalten, rechnung].join("\n")),
      "DATEV_Rechnungsausgang_1.zip": innerZip(xml),
      "DATEV_Rechnungsausgang_2.zip": innerZip(xml),
    });
    const result = await run(bytes);
    expect(result.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/XX-1111111111.*mehrdeutig/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 0 });
  });

  it("lässt ein Eingangsbild bei einer einzigen passenden Ausgangsrechnung offen (#1107)", async () => {
    await apiBeleg("Invoice/01", "1111111111111111112", "2024-01-15");
    const result = await run(exportZip("SKR03"));
    expect(result.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/1111111111111111112.*Richtung/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 0 });
  });

  it("ergänzt ein DATEV-Bild an der Provisionsgutschrift aus sevDesk 2.0 (Review #1107)", async () => {
    const number = "XX-1111111117";
    // Die Testdaten spiegeln die erfasste 2.0-Provisionsgutschrift. Die API speichert alle Gutschriften
    // als negative Einnahme; im Archiv erscheint die Provisionsgutschrift als Ausgabe.
    const [imp] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'sevdesk') returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, raw)
      values ('creditnote/ID_1', ${imp!.id}, 'sevdesk', 'creditnote', 'einnahme', ${number}, '2026-11-12', 'open', 'Musterkunde', -100, -19, -119, '[]', '[]',
              '{"bookingCategory":"PROVISION"}'::jsonb) returning id`;
    expect(await lex.legacyVoucherDetail(row!.id)).toMatchObject({ voucher: { direction: "ausgabe" } });

    const bytes = zip({
      "EXTF_Buchungsstapel_20261001_20261130.csv": fixture("buchhaltung-2.0/extf-buchungsstapel-gutschriften.csv"),
      "DATEV_Rechnungsausgang_20261001_20261130.zip": innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang-gutschriften.xml")),
    });
    const result = await run(bytes);
    expect(result.sevdeskExport?.hints).not.toContainEqual(expect.stringMatching(/XX-1111111117.*Richtung/i));
    expect(result.progress).toMatchObject({ imported: 0, files: 1 });
    expect(await sql`select voucher_id, role from lexoffice_voucher_files`).toEqual([{ voucher_id: row!.id, role: "datev-export" }]);
  });

  it.each([
    { moment: "vor dem ersten Dateianhang", lock: 72439, accepted: true },
    { moment: "während der letzten Fortschrittsmeldung", lock: 72440, accepted: true },
    { moment: "während der Fertigmeldung in der Transaktion", lock: 72441, accepted: true },
    { moment: "während PostgreSQL den Commit ausführt", lock: 72442, accepted: false },
  ])("ordnet den Abbruch $moment korrekt ein (Nachprüfung #1107)", async ({ lock, accepted }) => {
    const voucherId = await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    await sev.analyseSevdeskExport(exportZip("SKR03"), NAME);
    await sql`create function test_1107_warte_auf_abbruch() returns trigger language plpgsql as $$
      begin
        if new.status = 'laeuft' and not (new.progress->'sevdeskExport' ? 'note') then
          perform pg_advisory_xact_lock(72439);
        elsif new.status = 'laeuft' and new.progress->'sevdeskExport' ? 'note' then
          perform pg_advisory_xact_lock(72440);
        elsif new.status = 'fertig' then
          perform pg_advisory_xact_lock(72441);
        end if;
        return new;
      end
    $$`;
    await sql`create trigger test_1107_warte_auf_abbruch before update on lexoffice_imports
      for each row execute function test_1107_warte_auf_abbruch()`;
    await sql`create function test_1107_warte_beim_commit() returns trigger language plpgsql as $$
      begin
        perform pg_advisory_xact_lock(72442);
        return new;
      end
    $$`;
    await sql`create constraint trigger test_1107_warte_beim_commit
      after update on lexoffice_imports deferrable initially deferred for each row
      when (new.status = 'fertig') execute function test_1107_warte_beim_commit()`;
    try {
      const probe = await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(${lock})`;
        const id = await sev.startSevdeskExportImport(actor);
        for (let i = 0; i < 100; i += 1) {
          const [row] = await tx`select exists(select 1 from pg_locks where locktype = 'advisory' and objid = ${lock} and not granted) as wartet`;
          if (row!.wartet) break;
          if (i === 99) throw new Error("Der Lauf erreichte den getesteten Zeitpunkt nicht.");
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect((await sev.sevdeskExportImportStatus(id))?.status).toBe("laeuft");
        return { id, cancelled: sev.cancelSevdeskExportImport(id) };
      });
      const { id, cancelled } = probe;
      await expect.poll(async () => (await sev.sevdeskExportImportStatus(id))?.status).not.toBe("laeuft");
      expect(cancelled).toBe(accepted);
      const files = accepted ? 0 : 1;
      expect(await sev.sevdeskExportImportStatus(id)).toMatchObject({
        status: accepted ? "abgebrochen" : "fertig",
        progress: { files },
        sevdeskExport: { ergaenzteApiDateien: files },
      });
      expect(await counts()).toMatchObject({ vouchers: 0, files, archived: accepted ? 0 : 2, bookings: accepted ? 0 : 3 });
      expect(await sql`select role, state from legacy_file_states where voucher_id = ${voucherId}`).toEqual(
        accepted ? [] : [{ role: "datev-export", state: "nachgeladen" }],
      );
      expect(sev.cancelSevdeskExportImport(id)).toBe(false);
    } finally {
      await sql`drop trigger test_1107_warte_beim_commit on lexoffice_imports`;
      await sql`drop function test_1107_warte_beim_commit()`;
      await sql`drop trigger test_1107_warte_auf_abbruch on lexoffice_imports`;
      await sql`drop function test_1107_warte_auf_abbruch()`;
    }
  });

  it("rollt bei einem Fehler am Abschluss auch angehängte Dateien zurück (Review #1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    await sql`alter table lexoffice_imports add constraint test_1107_abschlussmeldung
      check (source <> 'sevdesk-export' or status <> 'fertig')`;
    try {
      const result = await run(exportZip("SKR03"));
      const actual = await counts();
      expect(result).toMatchObject({ status: "fehler", progress: { files: 0 } });
      expect(actual).toMatchObject({ vouchers: 0, files: 0, archived: 0, bookings: 0 });
      expect(result.sevdeskExport?.ergaenzteApiDateien).toBe(0);
    } finally {
      await sql`alter table lexoffice_imports drop constraint test_1107_abschlussmeldung`;
    }
  });

  function exportMitEinemBild(bytes: Uint8Array) {
    const xml = fixture("buchhaltung-2.0/document-rechnungsausgang.xml");
    const name = fileNamesOf(xml).find((s) => s.includes("_Rechnung_XX-1111111111_"))!;
    return zip({
      [STAPEL]: strToU8([kopf, spalten, rechnung].join("\n")),
      "DATEV_Rechnungsausgang_20240101_20241231.zip": zip({ "document.xml": xml, [name]: bytes }),
    });
  }

  it("meldet ein leeres Belegbild und übernimmt später die reparierte Datei (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    const leer = await run(exportMitEinemBild(new Uint8Array()));
    expect(leer.progress.files).toBe(0);
    expect(leer.sevdeskExport?.hints).toContainEqual(expect.stringMatching(/XX-1111111111.*leer/i));
    const repariert = await run(exportZip("SKR03"));
    expect(repariert.progress.files).toBe(1);
    expect(await counts()).toMatchObject({ vouchers: 0, files: 1 });
  });

  it("archiviert ein DATEV-Bild, lässt die PDF-Übernahme einer offenen Ausgangsrechnung aber gesperrt (#1107)", async () => {
    const id = await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15", "einnahme", "open");
    const ergebnis = await run(exportMitEinemBild(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 37])));
    expect(ergebnis.progress.files).toBe(1);
    expect(await lex.legacyVoucherDetail(id)).toMatchObject({ files: [{ role: "datev-export", mimeType: "image/jpeg" }] });
    const post = (await open.openLegacyItems("2024-12-31")).find((item) => item.id === id);
    expect(post).toMatchObject({ blocker: expect.stringMatching(/keine Datei|PDF/) });
  });

  it("meldet nach einem zurückgerollten Import keine angehängten Bilder (#1107)", async () => {
    await apiBeleg("Invoice/01", "XX-1111111111", "2024-01-15");
    await apiBeleg("Voucher/02", "1111111111111111112", "2024-01-15", "ausgabe");
    // Simuliert eine Schreibstörung am zweiten Bild nach dem ersten Anhang.
    await sql`alter table lexoffice_voucher_files add constraint test_1107_zweites_bild check (filename not like '%Ausgabebeleg%')`;
    const bytes = exportZip("SKR03");
    try {
      const fehlgeschlagen = await run(bytes);
      expect(fehlgeschlagen).toMatchObject({ status: "fehler", progress: { files: 0 }, sevdeskExport: { ergaenzteApiDateien: 0 } });
      expect(await counts()).toMatchObject({ vouchers: 0, files: 0, archived: 0, bookings: 0 });
    } finally {
      await sql`alter table lexoffice_voucher_files drop constraint test_1107_zweites_bild`;
    }
    expect((await run(bytes)).progress.files).toBe(2);
  });

  it.each(["SKR03", "SKR04"] as const)(
    "Mischjahr (%s): Belege aus Lexoffice bis zum Wechsel, danach der Export aus sevDesk; dessen Teil zählt aus dem Stapel",
    async (kontenrahmen) => {
      await company(kontenrahmen, "soll");
      const [imp] =
        await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{"phase":"fertig"}'::jsonb, 'lexoffice') returning id`;
      await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, source, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
        values ('lex-1', ${imp!.id}, 'lexoffice', 'salesinvoice', 'einnahme', 'LX-1', '2024-01-05', 'paid', 'Kunde', 10000, 1900, 11900,
          '[{"rate":1900,"net":10000,"tax":1900}]'::jsonb, '[]'::jsonb, null, '{}'::jsonb)`;
      await run(exportZip(kontenrahmen));
      const year = (await lex.reconciliation()).years.find((y) => y.year === 2024)!;
      // Lexoffice 100,00 + 19,00, dazu aus dem Stapel des Exports Rechnung 84,03 + 15,97 und Ausgabe 84,03 + 15,97
      expect(year.einnahmen).toMatchObject({ net: 10000 + 8403, tax: 1900 + 1597 });
      expect(year.ausgaben).toMatchObject({ net: 8403, tax: 1597 });
    },
  );

  describe.each([
    ["SKR03", "soll"],
    ["SKR03", "ist"],
    ["SKR04", "soll"],
    ["SKR04", "ist"],
  ] as const)("Abgleich und offene Posten (%s, %s)", (kontenrahmen, versteuerung) => {
    it("Summen aus dem Stapel, das Darlehen zählt weder als Einnahme noch als Ausgabe, keine offenen Posten", async () => {
      await company(kontenrahmen, versteuerung);
      await run(exportZip(kontenrahmen));
      const rows = await sql`select type, direction, gross, raw->>'accountKind' as kind from lexoffice_vouchers order by number`;
      expect(rows.map((r) => [r.type, r.direction, r.gross, r.kind])).toEqual([
        ["purchaseinvoice", "ausgabe", 10000, "aufwand"],
        ["salesinvoice", "einnahme", 50000, "sonstige"],
        ["salesinvoice", "einnahme", 10000, "erloese"],
      ]);
      const year = (await lex.reconciliation()).years.find((y) => y.year === 2024)!;
      expect(year.sumsFrom).toBe("datev");
      expect(year.einnahmen).toMatchObject({ net: 8403, tax: 1597 });
      expect(year.ausgaben).toMatchObject({ net: 8403, tax: 1597 });
      expect(year.neutral).toEqual([]);
      const period = await lex.legacyVouchersForPeriod({ period: "2024", direction: "alle", search: "", withPayments: false, limit: 100 });
      expect(period.total).toBe(0);
      expect(await open.openLegacyItems()).toEqual([]);
    });
  });
});
