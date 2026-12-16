import { strToU8 } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixture, innerZip, zip } from "../../../../../../packages/import/src/sevdesk/export/testzip.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Review-Tests für Nebenstapel abweichender Wirtschaftsjahre im sevDesk-Export (#472, PR #2436):
 * Stichtag und Eröffnung für GmbH/UG, Analyse mit mehreren Nebenstapeln, FastBill-Jahre und Abgleich-Details.
 * Zeilen aus dem Auszug der Testdaten 2.0 (test-fixtures/sevdesk), Beträge und Nummern erfunden.
 */

const [kopf, spalten, rechnung, ausgabe] = new TextDecoder().decode(fixture("buchhaltung-2.0/extf-buchungsstapel-auszug.csv")).split("\n") as string[];
const kopfFuer = (jahr: number) => kopf!.replace(";20240101;4;20240101;20241231;", `;${jahr}0101;4;${jahr}0101;${jahr}1231;`);

const differenz = ausgabe!
  .replace(/"BEDI ""[^"]+"""/, "")
  .replace(/^100,00;"H"/, '0,01;"H"')
  .replace(";70002;4985;9;1501;", ";70002;4570;;0201;")
  .replace(";1111111111111111112;", ";ER-2024-7;")
  .replace(";84,03;", ";;")
  .replace(";15,97;", ";;");

const stapel = (jahr: number, ...zeilen: string[]) => strToU8([kopfFuer(jahr), spalten, ...zeilen].join("\n"));
const NEBENSTAPEL_2025 = "abweichende Wirtschaftsjahre/2025/EXTF_Buchungsstapel_20250101_bis_20251231.csv";

const exportZip = (jahr: number, stapelDateien: Record<string, Uint8Array>) =>
  zip({
    ...stapelDateien,
    [`EXTF_GP_Stamm_${jahr}0101_${jahr}1231.csv`]: fixture("buchhaltung-2.0/extf-gp-stamm.csv"),
    [`DATEV_Rechnungsausgang_${jahr}0101_${jahr}1231.zip`]: innerZip(fixture("buchhaltung-2.0/document-rechnungsausgang.xml")),
    [`DATEV_Rechnungseingang_${jahr}0101_${jahr}1231.zip`]: innerZip(fixture("buchhaltung-2.0/document-rechnungseingang.xml")),
  });

describe.skipIf(!testDatabaseUrl)("sevDesk-Export: Nebenstapel – Review (Postgres)", () => {
  let sev: typeof import("./sevdesk-export.ts");
  let archive: typeof import("./archive.ts");
  let abgleich: typeof import("./umzug-abgleich.ts");
  let fastbill: typeof import("./fastbill-datev.ts");
  let stichtag: typeof import("../auswertungen/index.ts");
  let eroeffnung: typeof import("./datev-eroeffnung.ts");
  let dbModule: typeof import("../../db/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    [sev, archive, abgleich, fastbill, stichtag, eroeffnung, dbModule] = await Promise.all([
      import("./sevdesk-export.ts"),
      import("./archive.ts"),
      import("./umzug-abgleich.ts"),
      import("./fastbill-datev.ts"),
      import("../auswertungen/index.ts"),
      import("./datev-eroeffnung.ts"),
      import("../../db/index.ts"),
    ]);
  }, 120_000);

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
      values (1, 'Nordlicht GmbH', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'soll', 'gmbh')`;
  });

  const uebernehmen = async (bytes: Uint8Array, name = "BITTE-ENTPACKEN_Buchungsstapel_2024.zip") => {
    await sev.analyseSevdeskExport(bytes, name);
    const id = await sev.startSevdeskExportImport(actor, { wait: true });
    expect((await sev.sevdeskExportImportStatus(id))!.status).toBe("fertig");
    return id;
  };

  it("Nebenstapel verschiebt bei GmbH weder lastStapelYear noch Übernahmestichtag oder Eröffnungsjahr", async () => {
    await uebernehmen(
      exportZip(2024, {
        "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!),
        [NEBENSTAPEL_2025]: stapel(2025, differenz),
      }),
    );

    expect(await stichtag.lastStapelYear(dbModule.db)).toBe(2024);
    expect(await stichtag.legacyTakeoverCutoff()).toMatchObject({ date: "2024-12-31", bookingDate: "2025-01-01" });
    expect(await eroeffnung.datevEroeffnung("2025-06-01")).toMatchObject({ schlussjahr: 2024, year: 2025, date: "2025-01-01" });
  });

  it("Analyse mit zwei Nebenstapeln: ein vorhandener Nebenstapel sperrt den zweiten nicht und nennt bei belegtem Hauptstapel die Archivdatei", async () => {
    const neben2023 = stapel(2023, differenz.replace(";ER-2024-7;", ";ER-2024-1;"));
    const neben2025 = stapel(2025, differenz);
    await archive.addArchiveFile(actor, {
      bytes: neben2023,
      filename: "EXTF_Buchungsstapel_20230101_bis_20231231.csv",
      kind: "datev",
      year: 2023,
    });

    const analyse = await sev.analyseSevdeskExport(
      exportZip(2024, {
        "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!),
        "abweichende Wirtschaftsjahre/2023/EXTF_Buchungsstapel_20230101_bis_20231231.csv": neben2023,
        [NEBENSTAPEL_2025]: neben2025,
      }),
      "BITTE-ENTPACKEN_Buchungsstapel_2024.zip",
    );
    expect(analyse.stacks).toEqual([
      expect.objectContaining({ name: "EXTF_Buchungsstapel_20240101_bis_20241231.csv", state: "neu" }),
      expect.objectContaining({ name: "abweichende Wirtschaftsjahre/2023/EXTF_Buchungsstapel_20230101_bis_20231231.csv", state: "vorhanden" }),
      expect.objectContaining({ name: NEBENSTAPEL_2025, state: "neu" }),
    ]);

    // Hauptstapel schon unter anderem Namen im Archiv: Nebenstapel nennt die Archivdatei als other
    await archive.addArchiveFile(actor, {
      bytes: stapel(2024, rechnung!),
      filename: "eigen_2024.csv",
      kind: "datev",
      year: 2024,
    });
    const belegt = await sev.analyseSevdeskExport(
      exportZip(2024, {
        "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!),
        [NEBENSTAPEL_2025]: neben2025,
      }),
      "BITTE-ENTPACKEN_Buchungsstapel_2024_neu.zip",
    );
    expect(belegt.stacks).toEqual([
      expect.objectContaining({ state: "zeitraum", other: "eigen_2024.csv" }),
      expect.objectContaining({ state: "zeitraum", other: "eigen_2024.csv" }),
    ]);
  });

  it("FastBill bietet ein Jahr mit nur einem Nebenstapel weiter für den DATEV-Stapel an", async () => {
    const importId = await uebernehmen(
      exportZip(2024, {
        "EXTF_Buchungsstapel_20240101_bis_20241231.csv": stapel(2024, rechnung!, ausgabe!),
        [NEBENSTAPEL_2025]: stapel(2025, differenz),
      }),
    );
    await sql`insert into lexoffice_vouchers
      (import_id, lexoffice_id, source, type, direction, number, date, status, contact_name, currency, net, tax, gross, taxes, categories, remark, raw)
      values (${importId}, 'fb-2025-1', 'fastbill', 'invoice', 'einnahme', 'FB-2025-1', '2025-03-10', 'paid', 'Kunde', 'EUR', 10000, 1900, 11900, '[]', '[]', '', '{}')`;

    expect(await fastbill.fastbillDatevYears()).toEqual([2025]);
  });

  it("Abgleich zeigt bei nur Nebenstapel „–“ bei der Belegprüfung, danach eigene Buchungen getrennt, und derselbe Hauptstapel legt keinen zweiten Nebenstapel an", async () => {
    const haupt2024 = stapel(2024, rechnung!, ausgabe!);
    const importId = await uebernehmen(
      exportZip(2024, { "EXTF_Buchungsstapel_20240101_bis_20241231.csv": haupt2024, [NEBENSTAPEL_2025]: stapel(2025, differenz) }),
    );
    // Passender Beleg für die Nebenstapel-Buchung ER-2024-7, damit unmatched = 0 ist
    await sql`insert into lexoffice_vouchers
      (import_id, lexoffice_id, source, type, direction, number, date, status, contact_name, currency, net, tax, gross, taxes, categories, remark, raw)
      values (${importId}, 'sd-2024-7', 'sevdesk', 'purchaseinvoice', 'ausgabe', 'ER-2024-7', '2024-11-15', 'paid', 'Lieferant', 'EUR', 10000, 1900, 11900, '[]', '[]', '', '{}')`;

    // Nur Nebenstapel in 2025: Belegprüfung bleibt offen mit „–“ statt „alle gefunden“
    const checksNurNeben = (await abgleich.reconciliation()).years.find((y) => y.year === 2025)!.checks;
    expect(checksNurNeben.find((c) => c.label === "Jede Buchung mit Belegnummer findet ihren Beleg")).toMatchObject({ ok: false, detail: "–" });

    // Zweiter Lauf mit identischem Hauptstapel (gleiche Prüfsumme) und geändertem Nebenstapel: Nebenstapel kommt nicht dazu
    await uebernehmen(
      exportZip(2024, {
        "EXTF_Buchungsstapel_20240101_bis_20241231.csv": haupt2024,
        [NEBENSTAPEL_2025]: stapel(2025, differenz.replace(";ER-2024-7;", ";ER-2024-8;")),
      }),
      "BITTE-ENTPACKEN_Buchungsstapel_2024_zweiter.zip",
    );
    expect((await sql`select voucher_field1 from datev_bookings where date = '2025-01-02' order by 1`).map((r) => r.voucher_field1)).toEqual(["ER-2024-7"]);

    // Eigener Stapel 2025 (2 Buchungen): Abgleich zählt eigene Buchungen und Nebenstapel getrennt
    const ausgabeAm = (ttmm: string) =>
      ausgabe!
        .replace(/"BEDI ""[^"]+"""/, "")
        .replace(";70002;4985;9;1501;", `;70002;4985;9;${ttmm};`)
        .replace(";1111111111111111112;", `;ER-2025-${ttmm};`);
    await archive.addArchiveFile(actor, {
      bytes: stapel(2025, ausgabeAm("0101"), ausgabeAm("1503")),
      filename: "EXTF_Buchungsstapel_20250101_bis_20251231.csv",
      kind: "datev",
      year: 2025,
    });
    const checksMitEigenem = (await abgleich.reconciliation()).years.find((y) => y.year === 2025)!.checks;
    expect(checksMitEigenem.find((c) => c.label === "DATEV-Buchungsstapel übernommen")).toMatchObject({
      ok: true,
      detail: "2 Buchungen, dazu 1 Buchung aus dem Export eines anderen Jahres",
    });
  });
});
