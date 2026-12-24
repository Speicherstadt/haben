import { kennzahlenAusJournal } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { auditNachtragen, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { type BHB_KONTEN, bhbExport, bhbStapel, bhbZeilen } from "./bhb-testexport.ts";

type Kontenrahmen = keyof typeof BHB_KONTEN;
const actor = "test-user";

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: archivieren und buchen (Postgres)", () => {
  let sql: postgres.Sql;
  let bhb: typeof import("./bhb-journal.ts");
  let datev: typeof import("./datev-buchen.ts");
  let paket: typeof import("./datev-paket.ts");
  let archiv: typeof import("../archiv/index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let auswertungen: typeof import("../auswertungen/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bhb = await import("./bhb-journal.ts");
    datev = await import("./datev-buchen.ts");
    paket = await import("./datev-paket.ts");
    archiv = await import("../archiv/index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    auswertungen = await import("../auswertungen/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function firma({ kr = "SKR03" as Kontenrahmen, versteuerung = "soll", rechtsform = "gmbh", kleinunternehmer = false } = {}) {
    await sql`insert into company (id, name, kleinunternehmer, rechtsform, kontenrahmen, versteuerung, bundesland)
      values (1, 'Nordlicht', ${kleinunternehmer}, ${rechtsform}, ${kr}, ${versteuerung}, 'HB')`;
  }
  beforeEach(async () => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate seals, audit_log, audit_chain, company, contacts, cash_entries, journal_entries, external_imports, lexoffice_voucher_files,
        lexoffice_vouchers, lexoffice_imports, vat_returns, year_closings, kleinunternehmer_changes cascade`;
      await tx`insert into audit_chain (id, seq, hash) values (1, 0, haben_audit_genesis())`;
      await tx`set local session_replication_role = origin`;
      await auditNachtragen(tx);
    });
  });

  const anzahl = async () =>
    (
      await sql`select (select count(*)::int from journal_entries) as journal, (select count(*)::int from external_imports) as import,
      (select count(*)::int from lexoffice_vouchers) as belege, (select count(*)::int from archive_files) as archiv`
    )[0];
  const importieren = async (parts = bhbExport("SKR03"), faelle: import("./datev-journal.ts").JournalFaelle = {}) => {
    const { ergebnis } = await bhb.bhbJournalVorschau(actor, parts, faelle);
    return bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: ergebnis!.pruefwert });
  };
  const befehlszeile = (parts = bhbExport("SKR03"), quelle = "BuchhaltungsButler", rc: string[] = []) =>
    datev.runDatevImport(actor, paket.datevPaket(archiv.bbStapel(parts), quelle, paket.rcAngaben(rc), "SKR03").paket);

  it.each([
    ["SKR03", "soll", "gmbh"],
    ["SKR04", "soll", "einzelunternehmen"],
    ["SKR04", "ist", "gmbh"],
    ["SKR03", "ist", "einzelunternehmen"],
  ] as const)("zeigt die Zahlen je Jahr, ohne zu schreiben, und bucht genau sie (%s, %s, %s)", async (kr, versteuerung, rechtsform) => {
    await firma({ kr, versteuerung, rechtsform });
    const parts = bhbExport(kr);
    const vorher = await anzahl();
    const { rc, ergebnis } = await bhb.bhbJournalVorschau(actor, parts, {});
    expect(await anzahl()).toEqual(vorher);
    expect(rc.map((b) => [b.externalId, b.gegenpartei, b.vorschlag, b.gebucht])).toEqual([
      ["2024/4", "Cloudwerk Inc.", "drittland", false],
      ["2025/6", "Nordic Apps Oy", "eu", false],
      ["2025/7", "Emerald Software Ltd.", "drittland", false],
    ]);
    // 2024: 1.000 − 100 − 200; Umsatzsteuer 190 + 38 (§ 13b) − 19 − 38. 2025: 500 − 160; 95 + 30,40 − 30,40
    expect(ergebnis).toMatchObject({
      neu: 7,
      vorhanden: 0,
      jahre: [
        { jahr: 2024, ergebnis: 70_000 },
        { jahr: 2025, ergebnis: 34_000 },
      ],
      umsatzsteuer: [
        { jahr: 2024, umsatz19: 100_000, umsatzsteuer: 19_000, kz46: 0, kz84: 20_000, kz85: 3_800, vorsteuer: 5_700, zahllast: 17_100 },
        { jahr: 2025, umsatz19: 50_000, umsatzsteuer: 9_500, kz46: 10_000, kz47: 1_900, kz84: 6_000, kz85: 1_140, zahllast: 9_500 },
      ],
    });
    for (const j of ergebnis!.jahre) expect(j.aktiva).toBe(j.passiva);

    const { journal } = await bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: ergebnis!.pruefwert });
    const { pruefwert: _, ...zahlen } = ergebnis!;
    expect(journal).toEqual(zahlen);
    expect(await anzahl()).toEqual({ journal: 7, import: 7, belege: 6, archiv: 2 });
    const { abschlussAusJournal } = await import("../jahresabschluss/index.ts");
    expect((await abschlussAusJournal(2025, kr)).report).toMatchObject({ jahresergebnis: 34_000, aktiva: ergebnis!.jahre[1]!.aktiva });
  });

  it("jede Buchung führt zu ihrem Beleg und zurück, mit den Kennungen der Befehlszeile", async () => {
    await firma();
    await importieren();
    const maerz = (await buchhaltung.loadJournal(2024, 3))[0]!;
    const [beleg] = await sql`select id from lexoffice_vouchers where lexoffice_id = 'booking/2024/2'`;
    expect(maerz.voucherId).toBe(beleg!.id);
    expect(await buchhaltung.buchungenZumArchivbeleg(beleg!.id as string)).toEqual([{ id: maerz.id, date: "2024-03-15", reversal: false }]);
    expect((await buchhaltung.loadJournal(2024, 1))[0]!.voucherId).toBeNull();
    // Dieselbe Quelle, dieselben Kennungen und derselbe Inhalt: Die Befehlszeile findet alles schon vor
    expect(await befehlszeile()).toMatchObject({ created: 0, duplicates: 7 });
    expect((await sql`select external_id from external_imports order by 1 limit 2`).map((r) => r.external_id)).toEqual(["2024/1", "2024/2"]);
  });

  it("der Verweis entsteht in jeder Reihenfolge: erst archiviert oder erst über die Befehlszeile gebucht", async () => {
    await firma();
    const parts = bhbExport("SKR03");
    await befehlszeile(parts);
    expect((await buchhaltung.loadJournal(2024, 3))[0]!.voucherId).toBeNull();
    expect(await importieren(parts)).toMatchObject({ vouchers: 6, journal: { neu: 0, vorhanden: 7 } });
    expect((await buchhaltung.loadJournal(2024, 3))[0]!.voucherId).not.toBeNull();
  });

  it("wer schon archiviert hat, bucht danach, ohne Belege doppelt abzulegen", async () => {
    await firma();
    const parts = bhbExport("SKR03");
    await archiv.startBuchhaltungsbutlerImport(actor, parts);
    const vorher = await anzahl();
    await importieren(parts);
    expect(await anzahl()).toEqual({ ...vorher, journal: 7, import: 7 });
  });

  it("ein geänderter Fall des § 13b steht in Vorschau und Voranmeldung; mit alten Angaben bucht Haben nicht", async () => {
    await firma();
    const parts = bhbExport("SKR03");
    const alt = (await bhb.bhbJournalVorschau(actor, parts, {})).ergebnis!;
    const faelle = { "2025/7": "eu" } as const;
    const neu = (await bhb.bhbJournalVorschau(actor, parts, faelle)).ergebnis!;
    expect(neu.umsatzsteuer[1]).toMatchObject({ kz46: 16_000, kz47: 3_040, kz84: 0, kz85: 0, zahllast: 9_500 });
    const vorher = await anzahl();
    const andereDatei = bhbExport("SKR03", bhbZeilen("SKR03").slice(0, -1));
    await expect(bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: alt.pruefwert })).rejects.toThrow(/seit der Vorschau geändert/);
    await expect(bhb.bhbImportMitJournal(actor, andereDatei, { faelle: {}, pruefwert: alt.pruefwert })).rejects.toThrow(/seit der Vorschau geändert/);
    expect(await anzahl()).toEqual(vorher);

    await bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: neu.pruefwert });
    const { computeVatFigures } = await import("../umsatzsteuer/index.ts");
    expect(await computeVatFigures({ year: 2025, month: 3 })).toMatchObject({ kz46: 6_000, kz47: 1_140, kz84: 0 });

    // Der gebuchte Fall gilt weiter, auch wenn der Schlüssel den anderen nahelegt; ändern lässt er sich nicht mehr
    const { rc, ergebnis } = await bhb.bhbJournalVorschau(actor, parts, {});
    expect(rc.find((b) => b.externalId === "2025/7")).toMatchObject({ vorschlag: "drittland", fall: "eu", gebucht: true });
    expect(ergebnis).toMatchObject({ neu: 0, vorhanden: 7 });
    await expect(bhb.bhbJournalVorschau(actor, parts, { "2025/7": "drittland" })).rejects.toThrow(
      /2025\/7 ist endgültig gebucht und weicht von diesem Export ab/,
    );
  });

  it("Bauleistung im Inland: wählbar, in Kz 84/85 mit eigenem Schlüssel, und beim zweiten Lauf als gebucht erkannt", async () => {
    await firma();
    const parts = bhbExport("SKR03", [{ nr: 1, datum: "2025-05-20", betrag: "1000,00", gegen: "4964", bu: "94", gegenpartei: "Baubetrieb" }]);
    expect((await bhb.bhbJournalVorschau(actor, parts, {})).ergebnis).toBeNull();
    const { journal } = await importieren(parts, { "2025/1": "bau" });
    expect(journal.umsatzsteuer).toMatchObject([{ kz46: 0, kz84: 100_000, kz85: 19_000, zahllast: 0 }]);
    expect(await sql`select distinct tax_code from journal_lines where tax_code is not null`).toEqual([{ tax_code: "RC13bInland" }]);
    expect(await bhb.bhbJournalVorschau(actor, parts, {})).toMatchObject({ rc: [{ fall: "bau", gebucht: true }], ergebnis: { neu: 0, vorhanden: 1 } });
    expect(await befehlszeile(parts, "BuchhaltungsButler", ["94=bau"])).toMatchObject({ created: 0, duplicates: 1 });
  });

  it("ohne Vorschlag muss eine Person den Fall wählen", async () => {
    await firma();
    const parts = bhbExport("SKR03", [...bhbZeilen("SKR03"), { nr: 8, datum: "2025-05-20", betrag: "75,00", gegen: "4964", bu: "501" }]);
    const offen = await bhb.bhbJournalVorschau(actor, parts, {});
    expect(offen.ergebnis).toBeNull();
    expect(offen.rc.at(-1)).toMatchObject({ externalId: "2025/8", vorschlag: null, fall: null });
    await expect(bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: "x:y" })).rejects.toThrow(/den Fall wählen/);
    expect((await bhb.bhbJournalVorschau(actor, parts, { "2025/8": "eu" })).ergebnis).toMatchObject({ neu: 8 });
  });

  it("ändern sich die Bücher nach der Vorschau, ist archiviert, aber nichts gebucht, und ein neuer Lauf holt es nach", async () => {
    await firma();
    const parts = bhbExport("SKR03");
    const { ergebnis } = await bhb.bhbJournalVorschau(actor, parts, {});
    await buchhaltung.createManualEntry(
      actor,
      {
        date: "2025-04-01",
        description: "Umbuchung",
        lines: [
          { account: "4970", debit: 500, credit: 0 },
          { account: "0840", debit: 0, credit: 500 },
        ],
      },
      "2026-12-24",
    );
    await expect(bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: ergebnis!.pruefwert })).rejects.toThrow(
      /^Der Export ist archiviert, gebucht ist nichts: .*seit der Vorschau geändert/,
    );
    expect(await anzahl()).toEqual({ journal: 1, import: 0, belege: 6, archiv: 2 });

    const erneut = await bhb.bhbJournalVorschau(actor, parts, {});
    expect(erneut.ergebnis!.hinweise).toContainEqual(expect.stringMatching(/^2025: Im Journal steht schon eine andere Buchung/));
    expect(erneut.ergebnis!.jahre[1]!.ergebnis).toBe(33_500);
    await bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: erneut.ergebnis!.pruefwert });
    expect(await anzahl()).toEqual({ journal: 8, import: 7, belege: 6, archiv: 2 });
  });

  it("bucht den Stapel allein; ohne zu buchen gibt es ohne Belege nichts zu importieren", async () => {
    await firma();
    const parts = [{ name: "EXTF_Buchungsstapel.csv", bytes: bhbStapel("SKR03", bhbZeilen("SKR03")) }];
    expect(archiv.bbSummary(await archiv.previewBbExport(parts))).toMatchObject({ ohneBelege: true, bookings: 7, files: 0 });
    await expect(archiv.startBuchhaltungsbutlerImport(actor, parts)).rejects.toThrow(/Ohne Belege gibt es nichts zu archivieren/);
    await importieren(parts);
    expect(await anzahl()).toEqual({ journal: 7, import: 7, belege: 0, archiv: 1 });
  });

  describe("was Haben ablehnt, in der Vorschau und auf der Befehlszeile", () => {
    const debitor = () => bhbExport("SKR03", [{ nr: 1, datum: "2025-01-10", betrag: "1190,00", sh: "S", konto: "10000", gegen: "8400", bu: "3" }]);
    const beide = async (grund: RegExp, parts = bhbExport("SKR03")) => {
      await expect(bhb.bhbJournalVorschau(actor, parts, {})).rejects.toThrow(grund);
      await expect(befehlszeile(parts)).rejects.toThrow(grund);
      expect(await anzahl()).toMatchObject({ import: 0, belege: 0 });
    };

    it("Umsätze über ein Debitorenkonto bei Ist-Versteuerung, bei Soll nicht", async () => {
      await firma({ versteuerung: "ist" });
      await beide(/Bei Ist-Versteuerung lassen sich Umsätze über ein Debitorenkonto nicht übernehmen: 2025\/1/, debitor());
      await sql`update company set versteuerung = 'soll'`;
      expect((await bhb.bhbJournalVorschau(actor, debitor(), {})).ergebnis!.umsatzsteuer).toMatchObject([{ umsatz19: 100_000, zahllast: 19_000 }]);
    });

    it("Steuer als Kleinunternehmer", async () => {
      await firma({ kleinunternehmer: true });
      await beide(/Laut Firmendaten bist du Kleinunternehmer/);
    });

    // § 13b Abs. 5: Auch Kleinunternehmer schulden die Steuer; an den Firmendaten ist dann nichts falsch
    it("§ 13b als Kleinunternehmer, ohne die Firmendaten in Zweifel zu ziehen", async () => {
      await firma({ kleinunternehmer: true });
      const nur13b = bhbExport("SKR03", [{ nr: 1, datum: "2025-01-10", betrag: "200,00", gegen: "4964", bu: "511" }]);
      await beide(/^Als Kleinunternehmer .*§ 13b.*ohne Vorsteuerabzug.*: 2025\/1/, nur13b);
      await expect(bhb.bhbJournalVorschau(actor, nur13b, {})).rejects.not.toThrow(/Firmendaten/);
    });

    it("einen schon gemeldeten Monat", async () => {
      await firma();
      await sql`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (2024, 3, 'sent', 'manuell', now(), now())`;
      await beide(/schon gemeldet oder abgeschlossen: März 2024/);
    });

    it("ein abgeschlossenes Jahr", async () => {
      await firma();
      await sql`insert into year_closings (year) values (2024)`;
      await beide(/schon gemeldet oder abgeschlossen: Januar 2024, März 2024/);
    });

    it("dieselben Buchungen unter einem anderen Quellnamen", async () => {
      await firma();
      await befehlszeile(bhbExport("SKR03"), "Alter Name");
      await expect(bhb.bhbJournalVorschau(actor, bhbExport("SKR03"), {})).rejects.toThrow(/schon unter der Quelle „Alter Name“ im Journal/);
    });
  });

  it("ein zweiter Lauf nach dem Abschluss des Jahres meldet die Buchungen als vorhanden", async () => {
    await firma();
    await importieren();
    await sql`insert into year_closings (year) values (2024)`;
    expect((await bhb.bhbJournalVorschau(actor, bhbExport("SKR03"), {})).ergebnis).toMatchObject({ neu: 0, vorhanden: 7 });
  });

  describe("Archiv und Journal zählen nicht doppelt", () => {
    const stand = async (rechtsform: string) => ({
      euer: await auswertungen.euerForYear(2025),
      umsatzMonat: await auswertungen.umsatzImMonat("2025-01"),
      gesamtumsatz: (await auswertungen.gesamtumsatzForYear(2025)).items.flatMap((i) => i.gross ?? []),
      voranmeldung: kennzahlenAusJournal("SKR03", "soll", await zeilen()),
      datev: (await auswertungen.datevExport(2025)).bookings,
      offen: (await archiv.openLegacyItems()).length,
      rechtsform,
    });
    const zeilen = async () => {
      const rows = await sql`select l.entry_id, l.account, l.debit::int, l.credit::int, l.tax_code from journal_lines l`;
      const zeile = (r: postgres.Row) => ({ account: r.account, debit: r.debit, credit: r.credit, taxCode: r.tax_code });
      return [...new Set(rows.map((r) => r.entry_id))].map((id) => rows.filter((r) => r.entry_id === id).map(zeile));
    };

    it.each(["einzelunternehmen", "gmbh"])("EÜR, Umsatz, Gesamtumsatz, DATEV-Export und offene Posten (%s)", async (rechtsform) => {
      await firma({ rechtsform });
      await sql`update company set datev_berater_nr = 1001, datev_mandant_nr = 1`;
      await befehlszeile();
      const nurJournal = await stand(rechtsform);
      expect(nurJournal.umsatzMonat).toBeGreaterThan(0);
      expect(nurJournal.gesamtumsatz).toContain(59_500);
      await archiv.startBuchhaltungsbutlerImport(actor, bhbExport("SKR03"));
      expect(await stand(rechtsform)).toEqual(nurJournal);
      expect(nurJournal.offen).toBe(0);
    });

    it("der Abgleich der bisherigen Buchhaltung rechnet weiter nur mit dem Archiv", async () => {
      await firma({ rechtsform: "einzelunternehmen" });
      await archiv.startBuchhaltungsbutlerImport(actor, bhbExport("SKR03"));
      const vorher = await archiv.reconciliation();
      await importieren();
      expect((await archiv.reconciliation()).years).toEqual(vorher.years);
    });

    it("nach dem Buchen lehnt Haben eine Eröffnung aus demselben Stapel ab, und umgekehrt", async () => {
      await firma();
      await archiv.startBuchhaltungsbutlerImport(actor, bhbExport("SKR03"));
      const frei = (await archiv.datevEroeffnung("2026-12-24"))!;
      expect(frei).toMatchObject({ year: 2026, issues: [] });
      await importieren();
      expect((await archiv.datevEroeffnung("2026-12-24"))!.issues).toContainEqual(expect.stringMatching(/Vor dem 01.01.2026 gibt es schon Buchungen/));
      await expect(archiv.bookDatevEroeffnung(actor, { year: 2026, fingerprint: frei.fingerprint }, "2026-12-24")).rejects.toThrow(
        /Vor dem 01.01.2026 gibt es schon Buchungen/,
      );
    });

    it("nach einer Eröffnung aus dem Stapel bucht Haben die Jahre davor nicht mehr", async () => {
      await firma();
      await archiv.startBuchhaltungsbutlerImport(actor, bhbExport("SKR03"));
      const { fingerprint } = (await archiv.datevEroeffnung("2026-12-24"))!;
      await archiv.bookDatevEroeffnung(actor, { year: 2026, fingerprint }, "2026-12-24");
      await expect(bhb.bhbJournalVorschau(actor, bhbExport("SKR03"), {})).rejects.toThrow(/Die Bücher beginnen am 01.01.2026 mit der Eröffnung/);
    });
  });
});
