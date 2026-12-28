import { EventEmitter, once } from "node:events";
import { datevTestdatei } from "@haben/import/datev-testdatei";
import { kennzahlenAusJournal } from "@haben/core";
import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { alsDatei, bhbExport, bhbStapel, bhbZeilen, KONTEN } from "./datev-teststapel.ts";
import { actor, datevUmgebung, HEUTE } from "./datev-testumgebung.ts";

const STAPEL = bhbStapel(bhbZeilen());
const BUTLER = bhbExport();
const GEAENDERT = /seit der Vorschau geändert/;

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: archivieren und buchen (Postgres)", () => {
  const u = datevUmgebung();
  const vorschau = (parts = BUTLER, faelle = {}) => u.bhb.bhbJournalVorschau(actor, parts, faelle);

  it.each([
    ["SKR03", "soll", "gmbh"],
    ["SKR04", "ist", "einzelunternehmen"],
  ] as const)("zeigt die Zahlen je Jahr, ohne zu schreiben, und bucht genau sie (%s, %s, %s)", async (kr, versteuerung, rechtsform) => {
    await u.firma({ kr, versteuerung, rechtsform });
    const parts = bhbExport(bhbZeilen(kr), {}, KONTEN[kr].bank);
    const { rc, ergebnis } = await vorschau(parts);
    expect(await u.stand()).toMatchObject({ journal: 0, belege: 0, stapel: 0 });
    expect(rc.map((b) => [b.externalId, b.vorschlag])).toEqual([
      ["2024/4", "drittland"],
      ["2025/6", "eu"],
      ["2025/7", "drittland"],
    ]);
    // 2024: 1.000 − 100 − 200; Umsatzsteuer 190 + 38 (§ 13b) − 19 − 38. 2025: 500 − 160; 95 + 30,40 − 30,40
    expect(ergebnis).toMatchObject({
      neu: 7,
      jahre: [{ ergebnis: 70_000 }, { ergebnis: 34_000 }],
      umsatzsteuer: [
        { umsatz19: 100_000, umsatzsteuer: 19_000, kz46: 0, kz84: 20_000, kz85: 3_800, vorsteuer: 5_700, zahllast: 17_100 },
        { umsatz19: 50_000, umsatzsteuer: 9_500, kz46: 10_000, kz47: 1_900, kz84: 6_000, kz85: 1_140, zahllast: 9_500 },
      ],
    });
    for (const j of ergebnis!.jahre) expect(j.aktiva).toBe(j.passiva);

    const { pruefwert, ...zahlen } = ergebnis!;
    expect((await u.bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert })).journal).toEqual(zahlen);
    expect(await u.stand()).toEqual({ journal: 7, belege: 6, stapelzeilen: 7, stapel: 1 });
    const { abschlussAusJournal } = await import("../jahresabschluss/index.ts");
    expect((await abschlussAusJournal(2025, kr)).report).toMatchObject({ jahresergebnis: 34_000, aktiva: ergebnis!.jahre[1]!.aktiva });
  });

  it("jede Buchung führt zu ihrem Beleg und zurück, auch wenn sie vor dem Archivieren entstand", async () => {
    await u.befehlszeile(STAPEL);
    expect((await u.buchhaltung.loadJournal(2024, 3))[0]!.voucherId).toBeNull();
    // Auch nach dem Abschluss des Jahres gilt Gebuchtes als vorhanden
    await u.sql`insert into year_closings (year) values (2024)`;
    expect(await u.importieren(BUTLER)).toMatchObject({ vouchers: 6, journal: { neu: 0, vorhanden: 7 } });
    const maerz = (await u.buchhaltung.loadJournal(2024, 3))[0]!;
    const [beleg] = await u.sql`select id from lexoffice_vouchers where lexoffice_id = 'booking/2024/2'`;
    expect(maerz.voucherId).toBe(beleg!.id);
    expect(await u.buchhaltung.buchungenZumArchivbeleg(beleg!.id as string)).toMatchObject([{ id: maerz.id }]);
  });

  it("ein geänderter Fall des § 13b steht in Vorschau und Voranmeldung und lässt sich nach dem Buchen nicht mehr ändern", async () => {
    const alt = (await vorschau()).ergebnis!;
    const faelle = { "2025/7": "eu" } as const;
    const neu = (await vorschau(BUTLER, faelle)).ergebnis!;
    expect(neu.umsatzsteuer[1]).toMatchObject({ kz46: 16_000, kz47: 3_040, kz84: 0, kz85: 0, zahllast: 9_500 });
    const andereDatei = bhbExport(bhbZeilen().slice(0, -1));
    await expect(u.bhb.bhbImportMitJournal(actor, BUTLER, { faelle, pruefwert: alt.pruefwert })).rejects.toThrow(GEAENDERT);
    await expect(u.bhb.bhbImportMitJournal(actor, andereDatei, { faelle: {}, pruefwert: alt.pruefwert })).rejects.toThrow(GEAENDERT);
    expect(await u.stand()).toMatchObject({ journal: 0, belege: 0 });

    await u.bhb.bhbImportMitJournal(actor, BUTLER, { faelle, pruefwert: neu.pruefwert });
    const { computeVatFigures } = await import("../umsatzsteuer/index.ts");
    expect(await computeVatFigures({ year: 2025, month: 3 })).toMatchObject({ kz46: 6_000, kz47: 1_140, kz84: 0 });
    const { rc, ergebnis } = await vorschau();
    expect(rc.find((b) => b.externalId === "2025/7")).toMatchObject({ vorschlag: "drittland", fall: "eu", gebucht: true });
    expect(ergebnis).toMatchObject({ neu: 0, vorhanden: 7 });
    await expect(vorschau(BUTLER, { "2025/7": "drittland" })).rejects.toThrow(/2025\/7 ist endgültig gebucht/);
  });

  it("ohne Vorschlag wählt eine Person den Fall, hier eine Bauleistung in Kz 84/85", async () => {
    const parts = bhbExport([{ nr: 1, datum: "2025-05-20", betrag: "1000,00", gegen: "4964", bu: "94" }]);
    expect(await vorschau(parts)).toMatchObject({ rc: [{ vorschlag: null, fall: null }], ergebnis: null });
    await expect(u.bhb.bhbImportMitJournal(actor, parts, { faelle: {}, pruefwert: "x:y" })).rejects.toThrow(/den Fall wählen/);
    const { journal } = await u.importieren(parts, { "2025/1": "bau" });
    expect(journal.umsatzsteuer).toMatchObject([{ kz46: 0, kz84: 100_000, kz85: 19_000, zahllast: 0 }]);
    expect(await vorschau(parts)).toMatchObject({ rc: [{ fall: "bau", gebucht: true }], ergebnis: { neu: 0, vorhanden: 1 } });
  });

  it("ändern sich die Bücher nach der Vorschau, ist archiviert, aber nichts gebucht, und ein neuer Lauf holt es nach", async () => {
    const { ergebnis } = await vorschau();
    const lines = [
      { account: "4970", debit: 500, credit: 0 },
      { account: "0840", debit: 0, credit: 500 },
    ];
    await u.buchhaltung.createManualEntry(actor, { date: "2025-04-01", description: "Umbuchung", lines }, HEUTE);
    await expect(u.bhb.bhbImportMitJournal(actor, BUTLER, { faelle: {}, pruefwert: ergebnis!.pruefwert })).rejects.toThrow(
      /^Der Export ist archiviert, gebucht ist nichts/,
    );
    expect(await u.stand()).toMatchObject({ journal: 1, belege: 6, stapel: 1 });
    expect((await u.importieren(BUTLER)).journal.jahre[1]!.ergebnis).toBe(33_500);
    expect(await u.stand()).toMatchObject({ journal: 8, belege: 6, stapel: 1 });
  });

  it("bucht den Stapel allein; ohne zu buchen gibt es ohne Belege nichts zu importieren", async () => {
    await expect(u.archiv.startBuchhaltungsbutlerImport(actor, alsDatei(STAPEL))).rejects.toThrow(/Ohne Belege/);
    await u.importieren(alsDatei(STAPEL));
    expect(await u.stand()).toMatchObject({ journal: 7, belege: 0, stapel: 1 });
  });

  describe("was Haben ablehnt, in der Vorschau und auf der Befehlszeile", () => {
    const beide = async (grund: RegExp, stapel = STAPEL) => {
      await expect(vorschau(alsDatei(stapel))).rejects.toThrow(grund);
      await expect(u.befehlszeile(stapel)).rejects.toThrow(grund);
      expect(await u.stand()).toMatchObject({ journal: 0 });
    };

    it("Umsätze über ein Debitorenkonto bei Ist-Versteuerung, bei Soll nicht", async () => {
      const debitor = bhbStapel([{ nr: 1, datum: "2025-01-10", betrag: "1190,00", sh: "S", konto: "10000", gegen: "8400", bu: "3" }]);
      expect((await vorschau(alsDatei(debitor))).ergebnis!.umsatzsteuer).toMatchObject([{ umsatz19: 100_000, zahllast: 19_000 }]);
      await u.firma({ versteuerung: "ist" });
      await beide(/Bei Ist-Versteuerung .*: 2025\/1/, debitor);
    });

    // § 13b Abs. 5: Auch Kleinunternehmer schulden die Steuer; an den Firmendaten ist dann nichts falsch
    it("Steuer als Kleinunternehmer, bei § 13b ohne die Firmendaten in Zweifel zu ziehen", async () => {
      await u.firma({ kleinunternehmer: true });
      await beide(/Laut Firmendaten bist du Kleinunternehmer/);
      await beide(/^Als Kleinunternehmer .*§ 13b/, bhbStapel([{ nr: 1, datum: "2025-01-10", betrag: "200,00", gegen: "4964", bu: "511" }]));
    });

    it("ein abgeschlossenes Jahr", async () => {
      await u.sql`insert into year_closings (year) values (2024)`;
      await beide(/schon gemeldet oder abgeschlossen/);
    });

    it("Belegdaten über Jahrzehnte, bevor es Sperren nimmt", async () => {
      const vertippt = datevTestdatei([{ datum: "02011924" }, { datum: "02012024" }], { wjBeginn: "20240101" });
      await beide(/von 1924 bis 2024/, vertippt);
    });

    it("einen Monat, dessen Meldung gerade festgeschrieben wird", async () => {
      const gemeldet = new EventEmitter();
      const festgeschrieben = once(gemeldet, "festschreiben");
      const angelegt = once(gemeldet, "angelegt");
      const meldung = u.sql.begin(async (tx) => {
        await tx`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (2024, 3, 'sent', 'manuell', now(), now())`;
        gemeldet.emit("angelegt");
        await festgeschrieben;
      });
      await angelegt;
      const lauf = u.befehlszeile(STAPEL).catch((error: Error) => error.message);
      // Bis der Import auf die Sperre der Meldung wartet
      await expect.poll(async () => (await u.sql`select 1 from pg_locks where locktype = 'advisory' and not granted`).length, { timeout: 10_000 }).toBe(1);
      gemeldet.emit("festschreiben");
      await meldung;
      expect(await lauf).toMatch(/schon gemeldet oder abgeschlossen: März 2024/);
      await beide(/März 2024/);
    });
  });

  describe("Archiv und Journal zählen nicht doppelt", () => {
    const zeilen = async () => {
      const rows = await u.sql`select l.entry_id, l.account, l.debit::int, l.credit::int, l.tax_code from journal_lines l`;
      const zeile = (r: postgres.Row) => ({ account: r.account, debit: r.debit, credit: r.credit, taxCode: r.tax_code });
      return [...new Set(rows.map((r) => r.entry_id))].map((id) => rows.filter((r) => r.entry_id === id).map(zeile));
    };
    const auswertungen = async () => {
      const a = await import("../auswertungen/index.ts");
      return {
        euer: await a.euerForYear(2025),
        umsatzMonat: await a.umsatzImMonat("2025-01"),
        gesamtumsatz: (await a.gesamtumsatzForYear(2025)).items.flatMap((i) => i.gross ?? []),
        voranmeldung: kennzahlenAusJournal("SKR03", "soll", await zeilen()),
        datev: (await a.datevExport(2025)).bookings,
        offen: (await u.archiv.openLegacyItems()).length,
      };
    };

    it.each(["einzelunternehmen", "gmbh"])("EÜR, Umsatz, Gesamtumsatz, DATEV-Export und offene Posten (%s)", async (rechtsform) => {
      await u.firma({ rechtsform });
      await u.sql`update company set datev_berater_nr = 1001, datev_mandant_nr = 1`;
      await u.befehlszeile(STAPEL);
      const nurJournal = await auswertungen();
      expect(nurJournal).toMatchObject({ gesamtumsatz: expect.arrayContaining([59_500]), offen: 0 });
      expect(nurJournal.umsatzMonat).toBeGreaterThan(0);
      await u.archiv.startBuchhaltungsbutlerImport(actor, BUTLER);
      expect(await auswertungen()).toEqual(nurJournal);
    });

    it("der Abgleich der bisherigen Buchhaltung rechnet weiter nur mit dem Archiv", async () => {
      await u.firma({ rechtsform: "einzelunternehmen" });
      await u.archiv.startBuchhaltungsbutlerImport(actor, BUTLER);
      const { years } = await u.archiv.reconciliation();
      await u.importieren(BUTLER);
      expect((await u.archiv.reconciliation()).years).toEqual(years);
    });

    it("Buchen und Eröffnung aus demselben Stapel schließen sich aus", async () => {
      await u.archiv.startBuchhaltungsbutlerImport(actor, BUTLER);
      const { fingerprint } = (await u.archiv.datevEroeffnung(HEUTE))!;
      const eroeffnen = () => u.archiv.bookDatevEroeffnung(actor, { year: 2026, fingerprint }, HEUTE);
      await eroeffnen();
      await expect(vorschau()).rejects.toThrow(/Die Bücher beginnen am 01.01.2026 mit der Eröffnung/);
      await u.firma();
      await u.importieren(BUTLER);
      await expect(eroeffnen()).rejects.toThrow(/Vor dem 01.01.2026 gibt es schon Buchungen/);
    });
  });
});
