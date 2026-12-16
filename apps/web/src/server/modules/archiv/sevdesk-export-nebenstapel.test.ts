import { strToU8 } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixture, innerZip, zip } from "../../../../../../packages/import/src/sevdesk/export/testzip.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Stapel unter „abweichende Wirtschaftsjahre/<Jahr>/“ in der Export-ZIP von sevDesk: Der Export eines Jahres legt dort
 * Buchungen seiner Belege ab, die in ein anderes Jahr fallen, etwa eine Zahlungsdifferenz am 02.01. des Folgejahres zu
 * einer Rechnung vom November. Der Kopf des Stapels nennt trotzdem das ganze Folgejahr. So ein Nebenstapel ist nicht
 * der Buchungsstapel des Folgejahres: Er darf ihn weder im Abgleich ersetzen noch beim späteren Übernehmen sperren.
 * Zeilen aus dem Auszug der Testdaten 2.0 (test-fixtures/sevdesk), Beträge und Nummern erfunden.
 */

const [kopf, spalten, rechnung, ausgabe] = new TextDecoder().decode(fixture("buchhaltung-2.0/extf-buchungsstapel-auszug.csv")).split("\n") as string[];
const kopfFuer = (jahr: number) => kopf!.replace(";20240101;4;20240101;20241231;", `;${jahr}0101;4;${jahr}0101;${jahr}1231;`);

/** Zahlungsdifferenz ohne Beleglink und ohne Belegdaten, Belegdatum 02.01. */
const differenz = ausgabe!
  .replace(/"BEDI ""[^"]+"""/, "")
  .replace(/^100,00;"H"/, '0,01;"H"')
  .replace(";70002;4985;9;1501;", ";70002;4570;;0201;")
  .replace(";1111111111111111112;", ";ER-2024-7;")
  .replace(";84,03;", ";;")
  .replace(";15,97;", ";;");

/** Ausgabe an einem Tag (TTMM) des Jahres, ohne Beleglink */
const ausgabeAm = (ttmm: string) =>
  ausgabe!
    .replace(/"BEDI ""[^"]+"""/, "")
    .replace(";70002;4985;9;1501;", `;70002;4985;9;${ttmm};`)
    .replace(";1111111111111111112;", `;ER-2025-${ttmm};`);
/** Stapel des Folgejahres selbst: Buchungen vom 01.01. bis 15.03., also auch über den Tag des Nebenstapels */
const folgejahr = () => stapel(2025, ausgabeAm("0101"), ausgabeAm("1503"));

const stapel = (jahr: number, ...zeilen: string[]) => strToU8([kopfFuer(jahr), spalten, ...zeilen].join("\n"));
const NEBENSTAPEL = "abweichende Wirtschaftsjahre/2025/EXTF_Buchungsstapel_20250101_bis_20251231.csv";

/** Export-ZIP mit Stammdaten und Belegordnern; `stapel`: Pfad in der ZIP und Inhalt */
const exportZip = (jahr: number, stapelDateien: Record<string, Uint8Array>) =>
  zip({
    ...stapelDateien,
    [`EXTF_GP_Stamm_${jahr}0101_${jahr}1231.csv`]: fixture("buchhaltung-2.0/extf-gp-stamm.csv"),
    [`DATEV_Rechnungsausgang_${jahr}0101_${jahr}1231.zip`]: innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang.xml")),
    [`DATEV_Rechnungseingang_${jahr}0101_${jahr}1231.zip`]: innerZip(fixture("buchhaltung-2.0/document-rechnungseingang.xml")),
  });

const export2024 = (nebenstapel = stapel(2025, differenz)) =>
  exportZip(2024, { "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!), [NEBENSTAPEL]: nebenstapel });

describe.skipIf(!testDatabaseUrl)("sevDesk-Export: Nebenstapel abweichender Wirtschaftsjahre (Postgres)", () => {
  let sev: typeof import("./sevdesk-export.ts");
  let archive: typeof import("./archive.ts");
  let abgleich: typeof import("./umzug-abgleich.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    sev = await import("./sevdesk-export.ts");
    archive = await import("./archive.ts");
    abgleich = await import("./umzug-abgleich.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
    });
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
    await sev.analyseSevdeskExport(export2024(), "BITTE-ENTPACKEN_Buchungsstapel_1_1_20240101_bis_20241231.zip");
    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))!.status).toBe("fertig");
  });

  const stapelCheck = async (jahr: number) =>
    (await abgleich.reconciliation()).years.find((y) => y.year === jahr)?.checks.find((c) => c.label === "DATEV-Buchungsstapel übernommen");

  it("der Nebenstapel gilt im Abgleich nicht als Buchungsstapel des Folgejahres", async () => {
    expect(await sql`select count(*)::int as n from datev_bookings where date = '2025-01-02'`).toEqual([{ n: 1 }]);
    expect(await stapelCheck(2024)).toMatchObject({ ok: true });
    expect(await stapelCheck(2025)).toMatchObject({ ok: false });
  });

  it("der Buchungsstapel des Folgejahres lässt sich danach übernehmen", async () => {
    await archive.addArchiveFile(actor, {
      bytes: folgejahr(),
      filename: "EXTF_Buchungsstapel_20250101_bis_20251231.csv",
      kind: "datev",
      year: 2025,
    });
    expect(await stapelCheck(2025)).toMatchObject({ ok: true });
  });

  it("die Analyse eines Exports des Folgejahres meldet den Zeitraum nicht als belegt", async () => {
    const analyse = await sev.analyseSevdeskExport(
      exportZip(2025, { "EXTF_Buchungsstapel_20250101_bis_20251231.csv": folgejahr() }),
      "BITTE-ENTPACKEN_Buchungsstapel_1_1_20250101_bis_20251231.zip",
    );
    expect(analyse.stacks).toEqual([expect.objectContaining({ state: "neu" })]);
  });

  /** Export eines Teils von `jahr` (TTMM bis TTMM) mit Nebenstapel des Folgejahres: Differenz `nummer` am 02.01. */
  const teilExport = (jahr: number, von: string, bis: string, nummer: string) =>
    exportZip(jahr, {
      [`EXTF_Buchungsstapel_${jahr}${von}_bis_${jahr}${bis}.csv`]: strToU8(
        [
          kopf!.replace(";20240101;4;20240101;20241231;", `;${jahr}0101;4;${jahr}${von};${jahr}${bis};`),
          spalten,
          ausgabe!.replace(";1501;", `;${von.slice(2)}${von.slice(0, 2)};`),
        ].join("\n"),
      ),
      [`abweichende Wirtschaftsjahre/${jahr + 1}/EXTF_Buchungsstapel_${jahr + 1}0101_bis_${jahr + 1}1231.csv`]: stapel(
        jahr + 1,
        differenz.replace(";ER-2024-7;", `;${nummer};`),
      ),
    });
  const uebernehmen = async (bytes: Uint8Array) => {
    await sev.analyseSevdeskExport(bytes, "BITTE-ENTPACKEN_Buchungsstapel_teil.zip");
    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))!.status).toBe("fertig");
  };
  const zweiterExport = () => export2024(stapel(2025, differenz.replace(";ER-2024-7;", ";ER-2024-8;")));
  const differenzen = async (tag: string) => (await sql`select voucher_field1 from datev_bookings where date = ${tag} order by 1`).map((r) => r.voucher_field1);

  it("zwei Exporte über getrennte Hälften eines Jahres bringen je ihren Nebenstapel mit, auch am selben Tag", async () => {
    await uebernehmen(teilExport(2023, "0101", "0630", "ER-2023-1"));
    await uebernehmen(teilExport(2023, "0701", "1231", "ER-2023-2"));
    expect(await differenzen("2024-01-02")).toEqual(["ER-2023-1", "ER-2023-2"]);
  });

  it("ein Export über einen schon übernommenen Zeitraum bringt seinen Nebenstapel nicht noch einmal", async () => {
    // Anderer Stand desselben Jahres: eine Ausgabe mehr, die Differenz mit anderer Nummer
    const mitAusgabe = exportZip(2024, {
      "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!, ausgabeAm("2001")),
      [NEBENSTAPEL]: stapel(2025, differenz.replace(";ER-2024-7;", ";ER-2024-8;")),
    });
    const analyse = await sev.analyseSevdeskExport(mitAusgabe, "BITTE-ENTPACKEN_Buchungsstapel_teil.zip");
    expect(analyse.stacks.map((s) => s.state)).toEqual(["zeitraum", "zeitraum"]);
    await uebernehmen(mitAusgabe);
    expect(await differenzen("2025-01-02")).toEqual(["ER-2024-7"]);
    expect(await stapelCheck(2025)).toMatchObject({ ok: false, detail: "fehlt, nur 1 Buchung aus dem Export eines anderen Jahres" });
  });

  it("derselbe Export mit anderem Nebenstapel: der Nebenstapel kommt nicht dazu", async () => {
    const analyse = await sev.analyseSevdeskExport(zweiterExport(), "BITTE-ENTPACKEN_Buchungsstapel_1_1_20240101_bis_20241231.zip");
    expect(analyse.stacks).toEqual([expect.objectContaining({ state: "vorhanden" }), expect.objectContaining({ state: "zeitraum" })]);
  });
});
