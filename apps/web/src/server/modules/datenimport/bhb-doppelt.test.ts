import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { alsDatei, type BhbZeile, bhbExport, bhbStapel, bhbZeilen } from "./datev-teststapel.ts";
import { actor, datevUmgebung } from "./datev-testumgebung.ts";

const ZEILEN = bhbZeilen();
const [JAHR1, JAHR2] = [ZEILEN.filter((z) => z.datum < "2025"), ZEILEN.filter((z) => z.datum >= "2025")];
/** Der Export mit Belegen trägt den Beleglink, der ohne nicht */
const mitBeleglink = (zeilen: BhbZeile[]) => zeilen.map((z): BhbZeile => (z.ohneBeleg ? z : { ...z, beleglink: `00000000-0000-4000-8000-00000000000${z.nr}` }));
/** Jeder Export trägt einen neuen Zeitstempel und ist damit eine andere Datei, auch mit denselben Buchungen */
const spaeter = (zeilen: BhbZeile[]) => bhbExport(zeilen, { erzeugt: "20260701170000000" });

describe.skipIf(!testDatabaseUrl)("BuchhaltungsButler: nichts doppelt (Postgres)", () => {
  const u = datevUmgebung();
  const vorschau = (parts: ReturnType<typeof bhbExport>) => u.bhb.bhbJournalVorschau(actor, parts, {});
  const archivieren = (parts: ReturnType<typeof bhbExport>) => u.archiv.startBuchhaltungsbutlerImport(actor, parts);

  it("erkennt eine Buchung unter anderem Quellnamen, auch wenn der Beleglink dazukam", async () => {
    await u.befehlszeile(bhbStapel(ZEILEN), "BB");
    const neu = bhbStapel(mitBeleglink(ZEILEN));
    await expect(vorschau(alsDatei(neu))).rejects.toThrow(/schon unter der Quelle „BB“/);
    await expect(u.befehlszeile(neu, "Neu")).rejects.toThrow(/schon unter der Quelle „BB“/);
    expect(await u.stand()).toMatchObject({ journal: 7 });
  });

  it("ohne Belege gebucht, die Belege später nachgereicht: Gebuchtes bleibt, wie es ist", async () => {
    await u.importieren(alsDatei(bhbStapel(ZEILEN)));
    const importe = () => u.sql`select external_id, payload_hash, payload from external_imports order by external_id`;
    const vorher = [...(await importe())];
    const lauf = await archivieren(spaeter(mitBeleglink(ZEILEN)));
    expect(await u.stand()).toEqual({ journal: 7, belege: 6, stapelzeilen: 7, stapel: 1 });
    // Der Jahresabgleich erkennt den Stapel des Imports an dieser Angabe
    const [stapel] = await u.sql`select id from archive_files where kind = 'datev'`;
    const [run] = await u.sql`select progress from lexoffice_imports where id = ${lauf.id}`;
    expect(run!.progress).toMatchObject({ datevFileIds: [stapel!.id] });
    expect((await u.importieren(spaeter(mitBeleglink(ZEILEN)))).journal).toMatchObject({ neu: 0, vorhanden: 7 });
    expect([...(await importe())]).toEqual(vorher);
    // Umgekehrt: mit Beleglink gebucht, später ohne
    const acht: BhbZeile[] = [{ nr: 8, datum: "2025-05-20", bu: "9" }];
    await u.befehlszeile(bhbStapel(mitBeleglink(acht)));
    expect(await u.befehlszeile(bhbStapel(acht))).toMatchObject({ created: 0, duplicates: 1 });
  });

  it.each<[string, Partial<BhbZeile>, string[]]>([
    ["Betrag", { betrag: "238,00" }, []],
    ["Fall des § 13b", {}, ["2024/4=eu"]],
  ])("nennt eine gebuchte Buchung endgültig, wenn außer dem Beleglink noch etwas anders ist: %s", async (_, neu, rc) => {
    const zeilen = ZEILEN.filter((z) => z.nr === 4);
    await u.befehlszeile(bhbStapel(zeilen));
    const anders = bhbStapel(mitBeleglink(zeilen.map((z) => ({ ...z, ...neu }))));
    await expect(u.befehlszeile(anders, undefined, rc)).rejects.toThrow(/2024\/4 ist endgültig gebucht/);
  });

  describe("bei einem Wirtschaftsjahr von Juli bis Juni", () => {
    const zeilen: BhbZeile[] = [
      { nr: 1, datum: "2024-09-10", bu: "9" },
      { nr: 2, datum: "2025-02-14", betrag: "238,00", bu: "9" },
    ];
    const wj = { wjBeginn: "20240701", bis: "20250630" };

    // Die Kennung trägt das Kalenderjahr, in dem der Zeitraum des Exports beginnt
    it("bucht denselben Vorgang aus einem Teilzeitraum nicht noch einmal", async () => {
      await u.firma({ beginn: 7 });
      await u.importieren(alsDatei(bhbStapel(zeilen, wj)));
      await expect(vorschau(alsDatei(bhbStapel(zeilen.slice(1), { ...wj, von: "20250101" })))).rejects.toThrow(/2024\/2/);
    });

    // Der Abschluss rechnet den Vortrag aus den Vorjahren: Eine Buchung davor änderte die festgeschriebene Bilanz
    it("lehnt ein Jahr vor einem abgeschlossenen ab, meldet schon Gebuchtes aber weiter als vorhanden", async () => {
      await u.firma({ beginn: 7 });
      const [erste, zweite] = zeilen.map((z) => bhbStapel([z], wj));
      await u.befehlszeile(erste!);
      const { pruefwert } = (await vorschau(alsDatei(zweite!))).ergebnis!;
      await u.sql`insert into year_closings (year) values (2026)`;
      const grund = /2026 ist schon abgeschlossen/;
      await expect(vorschau(alsDatei(zweite!))).rejects.toThrow(grund);
      await expect(u.bhb.bhbImportMitJournal(actor, alsDatei(zweite!), { faelle: {}, pruefwert })).rejects.toThrow(grund);
      await expect(u.befehlszeile(zweite!)).rejects.toThrow(grund);
      expect((await vorschau(alsDatei(erste!))).ergebnis).toMatchObject({ neu: 0, vorhanden: 1 });
    });
  });

  describe("denselben Zeitraum neu heruntergeladen", () => {
    it.each([
      ["erst archiviert, dann gebucht", [ZEILEN], ZEILEN, { journal: 7, stapel: 1 }],
      ["zwei Jahre einzeln archiviert, dann beide in einem Export gebucht", [JAHR1, JAHR2], ZEILEN, { journal: 7, stapel: 2 }],
      ["beide Jahre archiviert, dann ein einzelnes gebucht", [ZEILEN], JAHR2, { journal: 3, stapel: 1 }],
    ])("%s", async (_, archiviert, gebucht, stand) => {
      for (const zeilen of archiviert) await archivieren(bhbExport(zeilen));
      await u.importieren(spaeter(gebucht));
      expect(await u.stand()).toEqual({ belege: 6, stapelzeilen: 7, ...stand });
    });

    it.each([
      ["ein anderer Betrag", ZEILEN.map((z) => (z.nr === 3 ? { ...z, betrag: "238,00" } : z))],
      ["eine Buchung mehr nach dem letzten Tag", [...ZEILEN, { nr: 8, datum: "2025-12-04" }]],
      ["eine Buchung weniger am Ende", ZEILEN.slice(0, -1)],
      ["nur das erste Jahr archiviert, jetzt beide", ZEILEN, JAHR1],
    ])("lehnt vor dem ersten Schreiben ab, schon in der Vorschau: %s", async (_, neu, archiviert = ZEILEN) => {
      await archivieren(bhbExport(archiviert));
      const vorher = await u.stand();
      await expect(u.archiv.previewBbExport(spaeter(neu))).rejects.toThrow(/überschneidet sich/);
      await expect(u.importieren(spaeter(neu))).rejects.toThrow(/überschneidet sich/);
      expect(await u.stand()).toEqual(vorher);
    });
  });
});
