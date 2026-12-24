import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { type BhbZeile, bhbStapel, bhbZeilen } from "./bhb-testexport.ts";

const actor = "test-user";
const stapelAls = (csvText: string) => [{ name: "EXTF_Buchungsstapel.csv", bytes: new TextEncoder().encode(csvText) }];
const csv = (zeilen: BhbZeile[], erzeugt = "") => new TextDecoder().decode(bhbStapel("SKR03", zeilen, erzeugt));

/** Spalte „Beleglink“ anhängen, wie sie ein Export mit Belegen hat */
const mitBeleglink = (csv: string) =>
  csv
    .split("\r\n")
    .map((zeile, i) => (i === 0 ? zeile : `${zeile};"${i === 1 ? "Beleglink" : `BEDI ""00000000-0000-4000-8000-00000000000${i}""`}"`))
    .join("\r\n");

/** Kopf mit Wirtschaftsjahr ab Juli und eigenem Zeitraum */
const kopf = (csv: string, wjBeginn: string, von: string, bis: string) => {
  const [erste, ...rest] = csv.split("\r\n");
  const felder = erste!.split(";");
  Object.assign(felder, { 12: `"${wjBeginn}"`, 14: `"${von}"`, 15: `"${bis}"` });
  return [felder.join(";"), ...rest].join("\r\n");
};

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: nichts doppelt (Postgres)", () => {
  let sql: postgres.Sql;
  let bhb: typeof import("./bhb-journal.ts");
  let datev: typeof import("./datev-buchen.ts");
  let paket: typeof import("./datev-paket.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bhb = await import("./bhb-journal.ts");
    datev = await import("./datev-buchen.ts");
    paket = await import("./datev-paket.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate company, journal_entries, external_imports, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, vat_returns,
        year_closings cascade`;
      await tx`set local session_replication_role = origin`;
    });
  });
  const firma = (beginnMonat = 1) =>
    sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland, wirtschaftsjahr_beginn)
      values (1, 'Nordlicht', 'gmbh', 'SKR03', 'soll', 'HB', ${beginnMonat})`;
  const anzahl = async () =>
    (await sql`select (select count(*)::int from journal_entries) as journal, (select count(*)::int from lexoffice_vouchers) as belege`)[0];
  const importieren = async (parts: { name: string; bytes: Uint8Array }[]) => {
    const { ergebnis } = await bhb.bhbJournalVorschau(actor, parts, {});
    return bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: ergebnis!.pruefwert });
  };
  const befehlszeile = (parts: { bytes: Uint8Array }[], quelle: string, rc: string[] = []) =>
    datev.runDatevImport(actor, paket.datevPaket(parts[0]!.bytes, quelle, paket.rcAngaben(rc), "SKR03").paket);

  // Der Export mit Belegen trägt den Beleglink, der ohne nicht
  it("erkennt eine Buchung unter anderem Quellnamen auch, wenn der Beleglink dazukam", async () => {
    await firma();
    await befehlszeile(stapelAls(csv(bhbZeilen("SKR03"))), "BB");
    const neu = stapelAls(mitBeleglink(csv(bhbZeilen("SKR03"))));
    await expect(bhb.bhbJournalVorschau(actor, neu, {})).rejects.toThrow(/schon unter der Quelle „BB“ im Journal/);
    await expect(befehlszeile(neu, "Neu")).rejects.toThrow(/schon unter der Quelle „BB“ im Journal/);
    expect(await anzahl()).toMatchObject({ journal: 7 });
  });

  // Wirtschaftsjahr Juli bis Juni: Die Kennung trägt das Kalenderjahr, in dem der Zeitraum des Exports beginnt
  it("bucht bei abweichendem Wirtschaftsjahr denselben Vorgang aus einem Teilzeitraum nicht noch einmal", async () => {
    await firma(7);
    const zeilen: BhbZeile[] = [
      { nr: 1, datum: "2024-09-10", betrag: "119,00", gegen: "4930", bu: "9" },
      { nr: 2, datum: "2025-02-14", betrag: "238,00", gegen: "4930", bu: "9" },
    ];
    await importieren(stapelAls(kopf(csv(zeilen), "20240701", "20240701", "20250630")));
    const teil = stapelAls(kopf(csv(zeilen.slice(1), "20260701170000000"), "20240701", "20250101", "20250630"));
    await expect(importieren(teil)).rejects.toThrow(/2024\/2/);
    expect(await anzahl()).toMatchObject({ journal: 2 });
  });
});
