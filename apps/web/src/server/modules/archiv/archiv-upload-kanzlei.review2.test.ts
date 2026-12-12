import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review zu #2593, Runde 2: Storno per Generalumkehr in den Stapeln eines Uploads. Eine festgeschriebene Buchung ändert
 * die Kanzlei nicht, sie storniert sie per Generalumkehr und bucht, wenn nötig, neu. Im Export aus DATEV trägt der Storno
 * die Felder der stornierten Buchung mit getauschtem Soll/Haben und „1“ in „Generalumkehr (GU)“ (DATEV-Format,
 * Buchungsstapel). Beträge, Nummern und Namen erfunden.
 */

const SPALTEN =
  "Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum;Belegfeld 1;Belegfeld 2;Skonto;Buchungstext;EU-Land u. UStID;Generalumkehr (GU)";
const kopf = (skr: "03" | "04", von: string, bis: string, erzeugt: string) =>
  `"DTVF";700;21;"Buchungsstapel";13;${erzeugt};;"SV";"";"";1001;12345;20250101;4;${von};${bis};"Stapel";"";1;0;0;"EUR";;"";;;"${skr}";;;"";""`;
const zeile = (betrag: string, konto: string, gegen: string, bu: string, ttmm: string, beleg: string, text: string) =>
  `${betrag};"S";"EUR";;;;${konto};${gegen};"${bu}";${ttmm};"${beleg}";"";;"${text}"`;
/** Zeile mit USt-IdNr. und Generalumkehr */
const mit = (z: string, ustId: string, gu: "0" | "1" | "G") => `${z};"${ustId}";"${gu}"`;
/** Storno per Generalumkehr zu einer Zeile, wie DATEV ihn exportiert: Soll/Haben getauscht */
const storno = (z: string, gu: "1" | "G" = "1") => mit(z.replace(';"S";', ';"H";'), "", gu);
const stapel = (skr: "03" | "04", von: string, bis: string, zeilen: string[], erzeugt = "20260115100000000") =>
  new TextEncoder().encode([kopf(skr, von, bis, erzeugt), SPALTEN, ...zeilen].join("\r\n"));

/** Konten je Kontenrahmen: Forderungen, Erlöse aus sonstigen Leistungen im übrigen Gemeinschaftsgebiet, Bürobedarf, Verbindlichkeiten */
const KONTEN = {
  SKR03: { skr: "03", forderung: "1400", erloesEu: "8338", buero: "4930", verbindlichkeit: "1600" },
  SKR04: { skr: "04", forderung: "1200", erloesEu: "4338", buero: "6815", verbindlichkeit: "3300" },
} as const;

describe.skipIf(!testDatabaseUrl)("Review #2593, Runde 2: Storno per Generalumkehr in den Stapeln eines Uploads", () => {
  let uploads: typeof import("./archiv-upload.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const optionen = { kind: "datev" as const, year: null, note: "" };
  const dateien = async () => (await sql`select filename from archive_files order by filename`).map((f) => f.filename as string);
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

  it.each(Object.entries(KONTEN))(
    "%s: hält die Neubuchung mit nachgetragener USt-IdNr. nach einem Storno nicht für dieselbe Buchung wie das Original",
    async (_, k) => {
      // Januar: Beratung an einen Kunden in Frankreich, ohne USt-IdNr. gebucht. März: Storno per Generalumkehr und
      // dieselbe Buchung mit der USt-IdNr. (für die Zusammenfassende Meldung); sonst ist nichts anders
      const beratung = zeile("2000,00", k.forderung, k.erloesEu, "", "3101", "RE-9", "Beratung Beispiel SARL");
      const januar = { filename: "DTVF_Buchungsstapel_SV_2025_01.csv", bytes: stapel(k.skr, "20250101", "20250131", [mit(beratung, "", "0")]) };
      const maerz = {
        filename: "DTVF_Buchungsstapel_SV_2025_03.csv",
        bytes: stapel(k.skr, "20250301", "20250331", [storno(beratung), mit(beratung, "FR12345678901", "0")]),
      };
      const ergebnis = await uploads.archiveUploads(
        actor,
        [januar, maerz].map((datei) => new File([datei.bytes], datei.filename)),
        optionen,
      );
      expect(ergebnis.filter((r) => r.error)).toEqual([]);
      expect(await dateien()).toEqual([januar.filename, maerz.filename]);
      expect(await buchungen()).toBe(3);
    },
  );

  it.each(Object.entries(KONTEN))(
    "%s: hält einen doppelt gebuchten und per Generalumkehr stornierten Beleg nicht für einen zweimal exportierten Zeitraum",
    async (_, k) => {
      // Januar: die Eingangsrechnung. März: dieselbe Rechnung noch einmal gebucht (aus dem Vorsystem erneut übertragen),
      // dazu ihr Storno per Generalumkehr und eine Buchung des März
      const rechnung = zeile("119,00", k.buero, k.verbindlichkeit, "9", "2801", "ER-1", "Bürobedarf");
      const januar = { filename: "DTVF_Buchungsstapel_SV_2025_01.csv", bytes: stapel(k.skr, "20250101", "20250131", [mit(rechnung, "", "0")]) };
      const maerz = {
        filename: "DTVF_Buchungsstapel_SV_2025_03.csv",
        bytes: stapel(k.skr, "20250301", "20250331", [
          mit(rechnung, "", "0"),
          storno(rechnung),
          mit(zeile("59,50", k.buero, k.verbindlichkeit, "9", "1003", "ER-2", "Porto"), "", "0"),
        ]),
      };
      const ergebnis = await uploads.archiveUploads(
        actor,
        [januar, maerz].map((datei) => new File([datei.bytes], datei.filename)),
        optionen,
      );
      expect(ergebnis.filter((r) => r.error)).toEqual([]);
      expect(await dateien()).toEqual([januar.filename, maerz.filename]);
      expect(await buchungen()).toBe(4);
    },
  );

  it.each(Object.entries(KONTEN))("%s: erkennt einen zweimal exportierten März weiter, auch wenn er einen Storno enthält", async (_, k) => {
    const rechnung = zeile("119,00", k.buero, k.verbindlichkeit, "9", "2801", "ER-1", "Bürobedarf");
    const zeilen = [mit(rechnung, "", "0"), storno(rechnung), mit(zeile("59,50", k.buero, k.verbindlichkeit, "9", "1003", "ER-2", "Porto"), "", "0")];
    const januar = { filename: "DTVF_Buchungsstapel_SV_2025_01.csv", bytes: stapel(k.skr, "20250101", "20250131", [mit(rechnung, "", "0")]) };
    const maerz = { filename: "DTVF_Buchungsstapel_SV_2025_03.csv", bytes: stapel(k.skr, "20250301", "20250331", zeilen) };
    // Derselbe März noch einmal exportiert, nur der Zeitstempel im Kopf ist anders
    const nochmal = { filename: "DTVF_Buchungsstapel_SV_2025_03 (1).csv", bytes: stapel(k.skr, "20250301", "20250331", zeilen, "20260301090000000") };
    const ergebnis = await uploads.archiveUploads(
      actor,
      [januar, maerz, nochmal].map((datei) => new File([datei.bytes], datei.filename)),
      optionen,
    );
    expect(ergebnis[0]).toEqual({
      filename: nochmal.filename,
      error: `${nochmal.filename}: Zeile 4 ist dieselbe Buchung wie Zeile 4 in ${maerz.filename} (28.01.2025, 119,00\u00a0€, „Bürobedarf“). Ist derselbe Zeitraum zweimal exportiert?`,
    });
    expect(await dateien()).toEqual([]);
    expect(await buchungen()).toBe(0);
  });

  it.each(Object.entries(KONTEN))("%s: erkennt auch „G“ als Generalumkehr (DATEV-Format Feld 118: „G oder 1 = Generalumkehr“)", async (_, k) => {
    const rechnung = zeile("119,00", k.buero, k.verbindlichkeit, "9", "2801", "ER-1", "Bürobedarf");
    const januar = { filename: "DTVF_Buchungsstapel_SV_2025_01.csv", bytes: stapel(k.skr, "20250101", "20250131", [mit(rechnung, "", "0")]) };
    const maerz = {
      filename: "DTVF_Buchungsstapel_SV_2025_03.csv",
      bytes: stapel(k.skr, "20250301", "20250331", [
        mit(rechnung, "", "0"),
        storno(rechnung, "G"),
        mit(zeile("59,50", k.buero, k.verbindlichkeit, "9", "1003", "ER-2", "Porto"), "", "0"),
      ]),
    };
    const ergebnis = await uploads.archiveUploads(
      actor,
      [januar, maerz].map((datei) => new File([datei.bytes], datei.filename)),
      optionen,
    );
    expect(ergebnis.filter((r) => r.error)).toEqual([]);
    expect(await dateien()).toEqual([januar.filename, maerz.filename]);
    expect(await buchungen()).toBe(4);
  });
});
