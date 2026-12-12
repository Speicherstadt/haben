import { openAsBlob, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Ein Jahr aus der Kanzlei (#2593): DATEV liefert es als viele Buchungsstapel, je Monat einen aus dem Vorsystem (Herkunft
 * SV) und einen für den Lohn (LO), dazu Eröffnung, Abschluss (RE) und Anlagen (AN). Die Monatsstapel tragen nachgebuchte
 * Belege früherer Monate, die Abschlussbuchungen verteilen sich über das Jahr; die Zeiträume überschneiden sich also.
 * Ein Upload ist deshalb eine Einheit: Untereinander dürfen sich seine Stapel überschneiden, gegen das Archiv gilt die
 * Prüfung der Zeiträume wie bisher, und lehnt Haben eine Datei ab, übernimmt es keine.
 * Beträge, Nummern und Namen erfunden.
 */

const SPALTEN =
  "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext";
const kopf = (herkunft: string, von: string, bis: string, erzeugt = "20260115100000000") =>
  `"DTVF";700;21;"Buchungsstapel";13;${erzeugt};;"${herkunft}";"";"";1001;12345;20250101;4;${von};${bis};"Stapel";"";1;0;0;"EUR";;"";;;"03";;;"";""`;
const zeile = (betrag: string, konto: string, gegen: string, bu: string, ttmm: string, beleg: string, text: string) =>
  `${betrag};"S";"EUR";;;;${konto};${gegen};"${bu}";${ttmm};"${beleg}";"";;"${text}"`;
const stapel = (herkunft: string, von: string, bis: string, zeilen: string[], erzeugt?: string) =>
  new TextEncoder().encode([kopf(herkunft, von, bis, erzeugt), SPALTEN, ...zeilen].join("\r\n"));

/** Das Jahr 2025 als Satz von Stapeln, in der Reihenfolge der Dateinamen */
const jahr = (erzeugt?: string) => [
  {
    filename: "DTVF_Buchungsstapel_EB_2025.csv",
    bytes: stapel(
      "RE",
      "20250101",
      "20250101",
      [zeile("5000,00", "1200", "9000", "", "0101", "", "Eröffnung Bank"), zeile("5000,00", "9000", "0800", "", "0101", "", "Eröffnung Stammkapital")],
      erzeugt,
    ),
  },
  {
    filename: "DTVF_Buchungsstapel_SV_2025_01.csv",
    bytes: stapel(
      "SV",
      "20250101",
      "20250131",
      [zeile("1190,00", "1400", "8400", "", "1501", "RE-1", "Beispiel GmbH"), zeile("119,00", "4930", "1600", "9", "2801", "ER-1", "Bürobedarf")],
      erzeugt,
    ),
  },
  {
    filename: "DTVF_Buchungsstapel_LO_2025_01.csv",
    bytes: stapel("LO", "20250131", "20250131", [zeile("2000,00", "4120", "1200", "", "3101", "", "Lohn 01/2025")], erzeugt),
  },
  {
    filename: "DTVF_Buchungsstapel_SV_2025_02.csv",
    // Nachgebucht: ein Beleg vom 20.01. im Februar-Stapel
    bytes: stapel(
      "SV",
      "20250201",
      "20250228",
      [zeile("238,00", "1400", "8400", "", "1002", "RE-2", "Beispiel GmbH"), zeile("59,50", "4930", "1600", "9", "2001", "ER-2", "Porto")],
      erzeugt,
    ),
  },
  {
    filename: "DTVF_Buchungsstapel_LO_2025_02.csv",
    bytes: stapel("LO", "20250228", "20250228", [zeile("2000,00", "4120", "1200", "", "2802", "", "Lohn 02/2025")], erzeugt),
  },
  {
    filename: "DTVF_Buchungsstapel_SV_2025_03.csv",
    // Nachgebucht bis Anfang Januar: Der Stapel überdeckt fast das ganze Jahr
    bytes: stapel(
      "SV",
      "20250301",
      "20250331",
      [zeile("476,00", "1400", "8400", "", "0503", "RE-3", "Beispiel GmbH"), zeile("23,80", "4930", "1600", "9", "0301", "ER-3", "Bürobedarf")],
      erzeugt,
    ),
  },
  {
    filename: "DTVF_Buchungsstapel_RE_Abschluss_2025.csv",
    bytes: stapel(
      "RE",
      "20250101",
      "20251231",
      [zeile("300,00", "4957", "0977", "", "3101", "", "Rückstellung Abschluss"), zeile("150,00", "0980", "4360", "", "3103", "", "Abgrenzung Versicherung")],
      erzeugt,
    ),
  },
  {
    filename: "DTVF_Buchungsstapel_AN_2025.csv",
    bytes: stapel("AN", "20250101", "20251231", [zeile("400,00", "4830", "0320", "", "3103", "", "AfA Pkw")], erzeugt),
  },
];
const BUCHUNGEN = 13;
const alsDateien = (dateien: { bytes: Uint8Array; filename: string }[]) => dateien.map((datei) => new File([new Uint8Array(datei.bytes)], datei.filename));

// EXTF_GP_Stamm_*.csv aus dem sevDesk-Export, anonymisiert: Formatkategorie 16 „Debitoren/Kreditoren“
const gpStamm = new Uint8Array(
  readFileSync(new URL("../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/extf-gp-stamm.csv", import.meta.url)),
);

describe.skipIf(!testDatabaseUrl)("Archiv: ein Jahr aus der Kanzlei in einem Upload (#2593)", () => {
  let uploads: typeof import("./archiv-upload.ts");
  let archive: typeof import("./archive.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const optionen = { kind: "datev" as const, year: null, note: "" };
  const dateien = async () => sql`select kind, year, filename, note from archive_files order by filename`;
  const buchungen = async () => (await sql`select count(*)::int as n from datev_bookings`)[0]!.n as number;

  beforeAll(async () => {
    sql = await setupTestDb();
    uploads = await import("./archiv-upload.ts");
    archive = await import("./archive.ts");
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate archive_files cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("übernimmt alle Stapel eines Jahres in jeder Reihenfolge aus dateibasierten Originalen", async () => {
    const satz = jahr();
    // Rückwärts: der Abschluss- und der Anlagenstapel über das ganze Jahr zuerst
    const auswahl = [...satz].reverse();
    const eingabe = await Promise.all(
      auswahl.map(async (datei) => {
        const pfad = join(process.env.DOCUMENTS_DIR!, datei.filename);
        writeFileSync(pfad, datei.bytes);
        return new File([await openAsBlob(pfad)], datei.filename);
      }),
    );
    const ergebnis = await uploads.archiveUploads(actor, eingabe, optionen);
    expect(ergebnis.filter((r) => r.error)).toEqual([]);
    expect(ergebnis.map((r) => [r.filename, r.bookings])).toEqual(
      [...satz].reverse().map((d) => [d.filename, d.filename.includes("EB") || d.filename.includes("SV") || d.filename.includes("RE_") ? 2 : 1]),
    );
    expect((await dateien()).map((f) => [f.kind, f.year, f.filename])).toEqual(
      satz.map((d) => ["datev", 2025, d.filename]).sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    );
    expect(await buchungen()).toBe(BUCHUNGEN);
    for (const row of await archive.listArchiveFiles()) {
      const original = satz.find((datei) => datei.filename === row.filename)!;
      expect(row.size).toBe(original.bytes.byteLength);
      expect(row.mimeType).toBe("text/csv");
      expect(new Uint8Array((await archive.loadArchiveFile(row.id))!.bytes)).toEqual(original.bytes);
    }
  });

  it("übernimmt keine Datei, deren Inhalt sich nach dem Prüfen verändert hat", async () => {
    const store = await import("./archive-store.ts");
    const datei = jahr()[0]!;
    const pfad = join(process.env.DOCUMENTS_DIR!, datei.filename);
    writeFileSync(pfad, datei.bytes);
    const item = store.prepareArchiveFile({ ...datei, ...optionen });
    item.bytes = new File([await openAsBlob(pfad)], datei.filename);
    const veraendert = new Uint8Array(datei.bytes);
    veraendert[veraendert.length - 1] = veraendert[veraendert.length - 1]! ^ 1;
    writeFileSync(pfad, veraendert);
    await expect(store.addArchiveFiles(actor, [item])).rejects.toThrow("nach dem Prüfen verändert");
    expect(await dateien()).toEqual([]);
    expect(await buchungen()).toBe(0);
  });

  it("packt die ZIP der Kanzlei aus, auch mit Ordner, und legt jeden Stapel einzeln ab", async () => {
    const ordner = Object.fromEntries(jahr().map((d) => [d.filename, d.bytes]));
    const zip = zipSync({
      "Beispiel GmbH Fibu 2025": ordner,
      "__MACOSX/Beispiel GmbH Fibu 2025/._DTVF_Buchungsstapel_EB_2025.csv": new Uint8Array([0, 5, 22, 7]),
    });
    // Art und Jahr aus dem Formular gelten für die Stapel darin nicht
    const ergebnis = await uploads.archiveUploads(actor, [new File([zip], "Beispiel GmbH Fibu 2025.zip")], {
      kind: "sonstiges",
      year: 2024,
      note: "",
    });
    expect(ergebnis.filter((r) => r.error)).toEqual([]);
    expect(ergebnis).toHaveLength(8);
    const abgelegt = await dateien();
    expect(abgelegt.map((f) => [f.kind, f.year, f.filename])).toEqual(
      jahr()
        .map((d) => ["datev", 2025, d.filename])
        .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    );
    expect(abgelegt.every((f) => f.note === "Aus Beispiel GmbH Fibu 2025.zip")).toBe(true);
    expect(await buchungen()).toBe(BUCHUNGEN);
  });

  it("legt einen anderen DATEV-Export aus der ZIP als Sonstiges mit dem Jahr der Stapel ab", async () => {
    const [eb] = jahr();
    const zip = zipSync({ [eb!.filename]: eb!.bytes, "EXTF_GP_Stamm.csv": gpStamm });
    const ergebnis = await uploads.archiveUploads(actor, [new File([zip], "kanzlei.zip")], optionen);
    expect(ergebnis.filter((r) => r.error)).toEqual([]);
    expect((await dateien()).map((f) => [f.kind, f.year, f.filename])).toEqual([
      ["datev", 2025, eb!.filename],
      ["sonstiges", 2025, "EXTF_GP_Stamm.csv"],
    ]);
  });

  it("legt eine ZIP mit anderen Dateien wie bisher als eine Datei ab", async () => {
    const [eb] = jahr();
    const zip = zipSync({ [eb!.filename]: eb!.bytes, "liesmich.txt": new TextEncoder().encode("Export") });
    const ergebnis = await uploads.archiveUploads(actor, [new File([zip], "export.zip")], { kind: "sonstiges", year: 2025, note: "" });
    expect(ergebnis).toEqual([{ filename: "export.zip", bookings: 0, warnings: [] }]);
    expect((await dateien()).map((f) => [f.kind, f.filename])).toEqual([["sonstiges", "export.zip"]]);
    expect(await buchungen()).toBe(0);
  });

  it("lehnt denselben Satz noch einmal ab, auch mit neuem Kopf, und übernimmt nichts davon", async () => {
    await uploads.archiveUploads(actor, alsDateien(jahr()), optionen);
    const nochmal = await uploads.archiveUploads(actor, alsDateien(jahr("20260301090000000")), optionen);
    expect(nochmal.filter((r) => r.error)).toHaveLength(9);
    expect(nochmal.find((r) => r.filename === "DTVF_Buchungsstapel_LO_2025_02.csv")?.error).toMatch(/überschneidet sich mit/);
    expect(nochmal.at(-1)).toEqual({
      filename: "",
      error: "Keine Datei übernommen: Haben übernimmt einen Upload nur ganz, und 8 von 8 Dateien wurden abgelehnt.",
    });
    expect(await dateien()).toHaveLength(8);
    expect(await buchungen()).toBe(BUCHUNGEN);
  });

  it("prüft gegen das Archiv weiter die Zeiträume: ein später Stapel mit einem nachgebuchten Beleg wird abgelehnt", async () => {
    const [eb, januar, lohnJanuar, februar] = jahr();
    await uploads.archiveUploads(actor, alsDateien([eb!, januar!, lohnJanuar!]), optionen);
    const ergebnis = await uploads.archiveUploads(actor, alsDateien([februar!]), optionen);
    expect(ergebnis).toEqual([
      {
        filename: februar!.filename,
        error: `${februar!.filename}: Der Zeitraum 2025-01-20 bis 2025-02-10 überschneidet sich mit DTVF_Buchungsstapel_SV_2025_01.csv (2025-01-15 bis 2025-01-28). Jeder Zeitraum darf nur einmal übernommen werden.`,
      },
    ]);
    expect(await dateien()).toHaveLength(3);
  });

  it("übernimmt keine Datei, wenn eine abgelehnt wird", async () => {
    const kaputt = new TextEncoder().encode(
      [kopf("SV", "20250401", "20250430"), SPALTEN, `-10,00;"S";"EUR";;;;1400;8400;"";0504;"RE-4";"";;"Negativ"`].join("\r\n"),
    );
    const satz = [...jahr(), { filename: "DTVF_Buchungsstapel_SV_2025_04.csv", bytes: kaputt }];
    const ergebnis = await uploads.archiveUploads(actor, alsDateien(satz), optionen);
    expect(ergebnis.map((r) => r.filename)).toEqual(["DTVF_Buchungsstapel_SV_2025_04.csv", ""]);
    expect(ergebnis[0]!.error).toMatch(/^DTVF_Buchungsstapel_SV_2025_04\.csv: /);
    expect(ergebnis[1]!.error).toBe("Keine Datei übernommen: Haben übernimmt einen Upload nur ganz, und 1 von 9 Dateien wurde abgelehnt.");
    expect(await dateien()).toEqual([]);
    expect(await buchungen()).toBe(0);
  });

  it("übernimmt auch andere Arten nur zusammen: eine schon archivierte Datei hält den ganzen Upload auf", async () => {
    const auszug = new TextEncoder().encode("%PDF-1.4 Kontoauszug Januar");
    await archive.addArchiveFile(actor, { bytes: auszug, filename: "auszug-januar.pdf", kind: "kontoauszug", year: 2025 });
    const ergebnis = await uploads.archiveUploads(
      actor,
      [new File(["%PDF-1.4 Kontoauszug Februar"], "auszug-februar.pdf"), new File([auszug], "auszug-januar-kopie.pdf")],
      { kind: "kontoauszug", year: 2025, note: "" },
    );
    expect(ergebnis).toEqual([
      { filename: "auszug-januar-kopie.pdf", error: "auszug-januar-kopie.pdf: liegt schon im Archiv (als auszug-januar.pdf)." },
      { filename: "", error: "Keine Datei übernommen: Haben übernimmt einen Upload nur ganz, und 1 von 2 Dateien wurde abgelehnt." },
    ]);
    expect((await dateien()).map((f) => f.filename)).toEqual(["auszug-januar.pdf"]);
  });

  it("lehnt zwei Stapel mit derselben Buchung in einem Upload ab: derselbe Export zweimal", async () => {
    const [, januar] = jahr();
    const neuExportiert = { filename: "DTVF_Buchungsstapel_SV_2025_01 (1).csv", bytes: jahr("20260301090000000")[1]!.bytes };
    const ergebnis = await uploads.archiveUploads(actor, alsDateien([januar!, neuExportiert]), optionen);
    expect(ergebnis).toEqual([
      {
        filename: neuExportiert.filename,
        error: `${neuExportiert.filename}: Zeile 3 ist dieselbe Buchung wie Zeile 3 in ${januar!.filename} (15.01.2025, 1.190,00\u00a0€, „Beispiel GmbH“). Ist derselbe Zeitraum zweimal exportiert?`,
      },
      { filename: "", error: "Keine Datei übernommen: Haben übernimmt einen Upload nur ganz, und 1 von 2 Dateien wurde abgelehnt." },
    ]);
    expect(await dateien()).toEqual([]);
  });

  it("lehnt dieselbe Datei zweimal in einem Upload ab", async () => {
    const [eb] = jahr();
    const ergebnis = await uploads.archiveUploads(actor, alsDateien([eb!, { filename: "kopie.csv", bytes: eb!.bytes }]), optionen);
    expect(ergebnis[0]).toEqual({ filename: "kopie.csv", error: `kopie.csv: dieselbe Datei wie ${eb!.filename} in diesem Upload.` });
    expect(await dateien()).toEqual([]);
  });
});
