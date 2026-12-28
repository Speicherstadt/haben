import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { type BhbZeile, bhbExport } from "../datenimport/datev-teststapel.ts";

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

  const importieren = (parts: ReturnType<typeof bhbExport>) => bb.startBuchhaltungsbutlerImport("test-user", parts);

  it("jede Buchung zählt in ihrem Jahr", async () => {
    await importieren(bhbExport());
    const { years } = await (await import("./umzug-abgleich.ts")).reconciliation();
    expect(years.map((y) => [y.year, y.einnahmen.net]).sort()).toEqual([
      [2024, 100_000],
      [2025, 50_000],
    ]);
  });

  it("die hochgeladene ZIP und der Stapel liegen im Jahresexport beider Jahre", async () => {
    const parts = bhbExport();
    await importieren(parts);
    const { exportYear } = await import("./export.ts");
    for (const jahr of [2024, 2025]) {
      const teile: Uint8Array[] = [];
      for await (const teil of exportYear(jahr)) teile.push(teil);
      const dateien = unzipSync(new Uint8Array(Buffer.concat(teile)));
      expect(dateien["lexoffice/originale/sonstiges/export.zip"], `Jahr ${jahr}`).toEqual(parts[0]!.bytes);
      expect(dateien["lexoffice/originale/datev/EXTF_Buchungsstapel.csv"]).toBeDefined();
    }
  });

  // Wirtschaftsjahr Juli bis Juni: Die Kennung trägt das Kalenderjahr, in dem der Zeitraum des Exports beginnt
  it("legt bei abweichendem Wirtschaftsjahr einen Beleg aus einem Teilzeitraum nicht noch einmal ab", async () => {
    await sql`update company set rechtsform = 'gmbh', wirtschaftsjahr_beginn = 7`;
    const zeilen: BhbZeile[] = [
      { nr: 1, datum: "2024-09-10", bu: "9" },
      { nr: 2, datum: "2025-02-14", bu: "9" },
    ];
    const wj = { wjBeginn: "20240701", bis: "20250630" };
    await importieren(bhbExport(zeilen, wj));
    await expect(importieren(bhbExport(zeilen.slice(1), { ...wj, von: "20250101" }))).rejects.toThrow(/2024\/2/);
  });
});
