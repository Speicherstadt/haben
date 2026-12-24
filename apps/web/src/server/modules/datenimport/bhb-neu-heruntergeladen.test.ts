import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { type BhbZeile, bhbExport, bhbStapel, bhbZeilen } from "./bhb-testexport.ts";

const actor = "test-user";
const ZEILEN = bhbZeilen("SKR03");
const [JAHR1, JAHR2] = [ZEILEN.filter((z) => z.datum < "2025"), ZEILEN.filter((z) => z.datum >= "2025")];
const heruntergeladen = (zeilen: BhbZeile[], stunde: string) => bhbExport("SKR03", zeilen, undefined, `20260701${stunde}0000000`);
const nurStapel = (zeilen: BhbZeile[], stunde: string) => [{ name: "EXTF_Buchungsstapel.csv", bytes: bhbStapel("SKR03", zeilen, `20260701${stunde}0000000`) }];

// Jeder Export trägt einen neuen Zeitstempel und ist damit eine andere Datei, auch mit denselben Buchungen
describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: denselben Zeitraum neu heruntergeladen (Postgres)", () => {
  let sql: postgres.Sql;
  let bhb: typeof import("./bhb-journal.ts");
  let archiv: typeof import("../archiv/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bhb = await import("./bhb-journal.ts");
    archiv = await import("../archiv/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate company, journal_entries, external_imports, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports cascade`;
      await tx`set local session_replication_role = origin`;
    });
    await sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland) values (1, 'Nordlicht', 'gmbh', 'SKR03', 'soll', 'HB')`;
  });

  const stand = async () =>
    (
      await sql`select (select count(*)::int from journal_entries) as journal, (select count(*)::int from lexoffice_vouchers) as belege,
        (select count(*)::int from datev_bookings) as stapelzeilen, (select count(*)::int from archive_files where kind = 'datev') as stapel,
        (select count(*)::int from archive_files) as dateien, (select count(*)::int from lexoffice_imports) as laeufe`
    )[0];
  const buchen = async (parts: { name: string; bytes: Uint8Array }[]) => {
    const faelle = { "2025/6": "eu" } as const;
    const { ergebnis } = await bhb.bhbJournalVorschau(actor, parts, faelle);
    return bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: ergebnis!.pruefwert });
  };

  it("erst archiviert, später mit einem neuen Export gebucht", async () => {
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(ZEILEN, "08"));
    const { journal } = await buchen(heruntergeladen(ZEILEN, "17"));
    expect(journal).toMatchObject({ neu: 7, vorhanden: 0 });
    expect(await stand()).toMatchObject({ journal: 7, belege: 6, stapelzeilen: 7, stapel: 1 });
  });

  it("erst der Stapel allein gebucht, die Belege später nachgereicht", async () => {
    await buchen(nurStapel(ZEILEN, "08"));
    const lauf = await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(ZEILEN, "17"));
    expect(await stand()).toMatchObject({ journal: 7, belege: 6, stapelzeilen: 7, stapel: 1 });
    // Der Jahresabgleich erkennt den Stapel des Imports an dieser Angabe
    const [stapel] = await sql`select id from archive_files where kind = 'datev'`;
    const [{ progress }] = (await sql`select progress from lexoffice_imports where id = ${lauf.id}`) as unknown as [{ progress: { datevFileIds: string[] } }];
    expect(progress.datevFileIds).toEqual([stapel!.id]);
    expect((await buchen(heruntergeladen(ZEILEN, "18"))).journal).toMatchObject({ neu: 0, vorhanden: 7 });
  });

  it("zwei Jahre einzeln archiviert, dann beide in einem Export gebucht", async () => {
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(JAHR1, "08"));
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(JAHR2, "09"));
    expect((await buchen(heruntergeladen(ZEILEN, "17"))).journal).toMatchObject({ neu: 7, vorhanden: 0 });
    expect(await stand()).toMatchObject({ journal: 7, belege: 6, stapelzeilen: 7, stapel: 2 });
  });

  it("beide Jahre archiviert, dann ein einzelnes gebucht", async () => {
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(ZEILEN, "08"));
    expect((await buchen(heruntergeladen(JAHR2, "17"))).journal).toMatchObject({ neu: 3 });
    expect(await stand()).toMatchObject({ stapelzeilen: 7, stapel: 1 });
  });

  const geaendert = (nr: number, neu: Partial<BhbZeile>) => ZEILEN.map((z) => (z.nr === nr ? { ...z, ...neu } : z));
  it.each([
    ["ein anderer Betrag", geaendert(3, { betrag: "238,00" })],
    ["ein anderes Konto", geaendert(3, { gegen: "4940" })],
    ["ein anderer Sachverhalt", geaendert(6, { sachverhalt: "3" })],
    ["eine andere Buchungsnummer", geaendert(7, { nr: 8 })],
    ["eine Buchung mehr", [...ZEILEN, { nr: 8, datum: "2025-03-04", betrag: "10,00", gegen: "4930", bu: "9" }]],
    ["eine Buchung mehr nach dem letzten Tag", [...ZEILEN, { nr: 8, datum: "2025-12-04", betrag: "10,00", gegen: "4930", bu: "9" }]],
    ["eine Buchung weniger am Ende", ZEILEN.slice(0, -1)],
    ["nur das erste Jahr archiviert, jetzt beide", ZEILEN, JAHR1],
  ])("lehnt vor dem ersten Schreiben ab, schon in der Vorschau: %s", async (_, neu, archiviert = ZEILEN) => {
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(archiviert, "08"));
    const vorher = await stand();
    const parts = heruntergeladen(neu, "17");
    await expect(archiv.previewBbExport(parts)).rejects.toThrow(/überschneidet sich.*andere Buchungen/s);
    await expect(archiv.startBuchhaltungsbutlerImport(actor, parts)).rejects.toThrow(/überschneidet sich/);
    await expect(buchen(parts)).rejects.toThrow(/überschneidet sich/);
    expect(await stand()).toEqual(vorher);
  });

  it("lehnt ab, wenn ein archivierter Beleg dieselbe Kennung für eine andere Buchung trägt", async () => {
    await archiv.startBuchhaltungsbutlerImport(actor, heruntergeladen(JAHR2, "08"));
    // Etwa bei abweichendem Wirtschaftsjahr: Zeiträume ohne Überschneidung, beide mit dem Jahr 2025 in der Kennung
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files where kind = 'datev'`;
      await tx`update lexoffice_vouchers set gross = gross + 1 where lexoffice_id = 'booking/2025/6'`;
    });
    const vorher = await stand();
    await expect(archiv.previewBbExport(heruntergeladen(JAHR2, "17"))).rejects.toThrow(/2025\/6/);
    expect(await stand()).toEqual(vorher);
  });
});
