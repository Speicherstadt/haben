import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Der ganze Export als eine ZIP über zwei Geschäftsjahre; die Daten sind erfunden

const TITEL = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Beleginfo - Art 1",
  "Beleginfo - Inhalt 1",
  "Beleginfo - Art 2",
  "Beleginfo - Inhalt 2",
  "Datum Zuord. Steuerperiode",
];
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF");

function exportZip(): Uint8Array {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 12: "20230101", 13: "4", 14: "20230101", 15: "20241231", 26: "03" });
  const zeilen = [
    ["119,00", "S", "1200", "8400", "3", "0110", "Buchungsnummer", "1", "URL", "https://bb.example/1.pdf", "01102023"],
    ["238,00", "S", "1200", "8400", "3", "1402", "Buchungsnummer", "2", "URL", "https://bb.example/2.pdf", "14022024"],
  ];
  const csv = new TextEncoder().encode([kopf, TITEL, ...zeilen].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n"));
  return zipSync({ "EXTF_Buchungsstapel.csv": csv, "Belege/1.pdf": PDF, "Belege/2.pdf": PDF });
}

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: Export über zwei Jahre in einer ZIP (Postgres)", () => {
  let bb: typeof import("./buchhaltungsbutler.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    bb = await import("./buchhaltungsbutler.ts");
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
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'soll', 'einzelunternehmen')`;
  });

  it("jede Buchung zählt in ihrem Jahr, ein zweiter Import legt nichts doppelt ab", async () => {
    const parts = [{ name: "export.zip", bytes: exportZip() }];
    await bb.startBuchhaltungsbutlerImport("test-user", parts);
    await bb.startBuchhaltungsbutlerImport("test-user", parts);
    const { reconciliation } = await import("./umzug-abgleich.ts");
    const { years } = await reconciliation();
    expect(years.map((y) => [y.year, y.einnahmen.net]).sort()).toEqual([
      [2023, 10_000],
      [2024, 20_000],
    ]);
    expect((await sql`select lexoffice_id from lexoffice_vouchers order by 1`).map((r) => r.lexoffice_id)).toEqual(["booking/2023/1", "booking/2024/2"]);
    expect((await sql`select count(*)::int as n from datev_bookings`)[0]!.n).toBe(2);
  });

  it("die hochgeladene ZIP und der Stapel liegen im Jahresexport beider Jahre", async () => {
    const zip = exportZip();
    await bb.startBuchhaltungsbutlerImport("test-user", [{ name: "export.zip", bytes: zip }]);
    const { exportYear } = await import("./export.ts");
    for (const jahr of [2023, 2024]) {
      const teile: Uint8Array[] = [];
      for await (const teil of exportYear(jahr)) teile.push(teil);
      const dateien = unzipSync(new Uint8Array(Buffer.concat(teile)));
      expect(dateien["lexoffice/originale/sonstiges/export.zip"], `Jahr ${jahr}`).toEqual(zip);
      expect(strFromU8(dateien["lexoffice/originale/datev/EXTF_Buchungsstapel.csv"]!)).toContain("EXTF");
    }
  });

  // Wirtschaftsjahr Juli bis Juni: Die Kennung trägt das Kalenderjahr, in dem der Zeitraum des Exports beginnt
  it("legt bei abweichendem Wirtschaftsjahr einen Beleg aus einem Teilzeitraum nicht noch einmal ab", async () => {
    await sql`update company set rechtsform = 'gmbh', wirtschaftsjahr_beginn = 7`;
    const { bhbExport, bhbStapel } = await import("../datenimport/bhb-testexport.ts");
    const zeilen = [
      { nr: 1, datum: "2024-09-10", betrag: "119,00", gegen: "4930", bu: "9" },
      { nr: 2, datum: "2025-02-14", betrag: "238,00", gegen: "4930", bu: "9" },
    ];
    const exportAb = (von: string, auswahl: typeof zeilen) => {
      const [kopf, ...rest] = strFromU8(bhbStapel("SKR03", auswahl)).split("\r\n");
      const felder = kopf!.split(";");
      Object.assign(felder, { 12: '"20240701"', 14: `"${von}"`, 15: '"20250630"' });
      const dateien = unzipSync(bhbExport("SKR03", auswahl)[0]!.bytes);
      dateien["EXTF_Buchungsstapel.csv"] = new TextEncoder().encode([felder.join(";"), ...rest].join("\r\n"));
      return [{ name: "export.zip", bytes: zipSync(dateien) }];
    };
    const ganz = exportAb("20240701", zeilen);
    await bb.startBuchhaltungsbutlerImport("test-user", ganz);
    const teil = exportAb("20250101", zeilen.slice(1));
    await expect(bb.previewBbExport(teil)).rejects.toThrow(/2024\/2/);
    await expect(bb.startBuchhaltungsbutlerImport("test-user", teil)).rejects.toThrow(/2024\/2/);
    await bb.startBuchhaltungsbutlerImport("test-user", ganz);
    expect((await sql`select lexoffice_id from lexoffice_vouchers order by 1`).map((r) => r.lexoffice_id)).toEqual(["booking/2024/1", "booking/2024/2"]);
  });
});
