import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review zu #2593: dieselbe Buchung in zwei Stapeln eines Uploads. Beträge, Nummern und Namen erfunden.
 */

const SPALTEN =
  "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext";
const kopf = (von: string, bis: string, erzeugt: string) =>
  `"DTVF";700;21;"Buchungsstapel";13;${erzeugt};;"SV";"";"";1001;12345;20250101;4;${von};${bis};"Stapel";"";1;0;0;"EUR";;"";;;"03";;;"";""`;
const zeile = (betrag: string, konto: string, gegen: string, bu: string, ttmm: string, beleg: string, text: string) =>
  `${betrag};"S";"EUR";;;;${konto};${gegen};"${bu}";${ttmm};"${beleg}";"";;"${text}"`;
const stapel = (von: string, bis: string, zeilen: string[], erzeugt = "20260115100000000", spalten = SPALTEN) =>
  new TextEncoder().encode([kopf(von, bis, erzeugt), spalten, ...zeilen].join("\r\n"));

describe.skipIf(!testDatabaseUrl)("Review #2593: dieselbe Buchung in zwei Stapeln eines Uploads", () => {
  let uploads: typeof import("./archiv-upload.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const optionen = { kind: "datev" as const, year: null, note: "" };
  const dateien = async () => sql`select filename from archive_files order by filename`;
  const buchungen = async () => (await sql`select count(*)::int as n from datev_bookings`)[0]!.n as number;

  beforeAll(async () => {
    sql = await setupTestDb();
    uploads = await import("./archiv-upload.ts");
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate archive_files cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("erkennt denselben Monat zweimal exportiert auch, wenn beide Stapel in der ZIP gleich heißen (zwei Ordner)", async () => {
    // Derselbe Januar, zweimal aus DATEV exportiert (anderer Zeitstempel im Kopf), je in einem eigenen Ordner der ZIP
    const name = "DTVF_Buchungsstapel_SV_2025_01.csv";
    const zeilen = [zeile("1190,00", "1400", "8400", "", "1501", "RE-1", "Beispiel GmbH"), zeile("119,00", "4930", "1600", "9", "2801", "ER-1", "Bürobedarf")];
    const zip = zipSync({
      "Export Januar": { [name]: stapel("20250101", "20250131", zeilen, "20260115100000000") },
      "Export Januar neu": { [name]: stapel("20250101", "20250131", zeilen, "20260301090000000") },
    });
    const ergebnis = await uploads.archiveUploads(actor, [new File([zip], "kanzlei.zip")], optionen);
    // Sonst stünde jede Buchung des Januars doppelt im unveränderlichen Archiv
    expect(await buchungen()).toBe(0);
    expect(await dateien()).toEqual([]);
    expect(ergebnis[0]).toEqual({
      filename: name,
      error: `${name}: Zeile 3 ist dieselbe Buchung wie Zeile 3 in ${name} (15.01.2025, 1.190,00\u00a0€, „Beispiel GmbH“). Ist derselbe Zeitraum zweimal exportiert?`,
    });
  });

  it("hält eine Generalumkehr (Storno) in einem späteren Stapel nicht für dieselbe Buchung", async () => {
    // Januar: die Buchung. März: ihr Storno per Generalumkehr mit dem Datum des Originals und die richtige Buchung
    const original = zeile("119,00", "4930", "1600", "9", "2801", "ER-1", "Bürobedarf");
    const januar = { filename: "DTVF_Buchungsstapel_SV_2025_01.csv", bytes: stapel("20250101", "20250131", [original]) };
    const maerz = {
      filename: "DTVF_Buchungsstapel_SV_2025_03.csv",
      bytes: stapel(
        "20250301",
        "20250331",
        [`${original};1`, `${zeile("119,00", "4940", "1600", "9", "2801", "ER-1", "Bürobedarf")};0`],
        "20260115100000000",
        `${SPALTEN};Generalumkehr (GU)`,
      ),
    };
    const ergebnis = await uploads.archiveUploads(
      actor,
      [januar, maerz].map((datei) => new File([datei.bytes], datei.filename)),
      optionen,
    );
    expect(ergebnis.filter((r) => r.error)).toEqual([]);
    expect((await dateien()).map((f) => f.filename)).toEqual([januar.filename, maerz.filename]);
    expect(await buchungen()).toBe(3);
  });
});
