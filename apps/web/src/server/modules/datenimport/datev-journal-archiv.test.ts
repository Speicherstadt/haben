import { type DatevTestkopf, type DatevTestzeile, datevTestdatei } from "@haben/import/datev-testdatei";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { bhbExport, kleinesJahr, KONTEN, type StapelZeile } from "./datev-teststapel.ts";
import { actor, datevUmgebung, HEUTE } from "./datev-testumgebung.ts";

const k = KONTEN.SKR03;
const jahreskopf = (jahr: number): DatevTestkopf => ({ wjBeginn: `${jahr}0101` });
const datei = (name: string, zeilen: DatevTestzeile[], kopf = jahreskopf(2025)): [string, Uint8Array] => [name, datevTestdatei(zeilen, kopf)];

describe.skipIf(!testDatabaseUrl)("DATEV-Stapel aus dem Archiv ins Journal buchen (Postgres)", () => {
  const u = datevUmgebung();
  const befehlszeile = (zeilen: StapelZeile[], quelle = "Kanzlei") => u.befehlszeile(datevTestdatei(zeilen), quelle);

  it.each([
    ["SKR03", "soll", "03"],
    ["SKR04", "ist", "04"],
  ] as const)("%s, %s: Vorschau schreibt nichts, danach stehen Ergebnis und Steuer im Journal", async (kr, versteuerung, skr) => {
    await u.firma({ kr, versteuerung });
    await u.ablegen(datei("Kanzlei.csv", kleinesJahr(2025, kr), { skr }));
    const { ergebnis, rc } = await u.vorschau([2025]);
    expect(rc).toMatchObject([{ name: "Zeile 5 in Kanzlei.csv", vorschlag: "drittland", gebucht: false }]);
    expect(ergebnis).toMatchObject({ neu: 5, jahre: [{ jahr: 2025, ergebnis: 69_000 }], umsatzsteuer: [{ kz84: 20_000, zahllast: 17_100 }] });
    expect(await u.stand()).toMatchObject({ journal: 0 });
    await u.jahreBuchen([2025]);
    // Auch die zweite, gleiche Kontogebühr desselben Tages
    expect(await u.stand()).toMatchObject({ journal: 5 });
    expect(await u.vorschau([2025])).toMatchObject({ rc: [{ gebucht: true }], ergebnis: { neu: 0, vorhanden: 5 } });
    expect(await u.journal.archivJournalStand()).toEqual([{ jahr: 2025, buchungen: 5, gebucht: 5 }]);
  });

  it("mehrere Stapel eines Jahres: zusammen, und ein später archivierter Zeitraum kommt dazu", async () => {
    const jahr = kleinesJahr(2025);
    await u.ablegen(datei("Januar.csv", jahr.slice(0, 2), { bis: "20250228" }), datei("Maerz.csv", jahr.slice(2), { von: "20250301", bis: "20250331" }));
    expect(await u.jahreBuchen([2025])).toMatchObject({ neu: 5, jahre: [{ ergebnis: 69_000 }] });
    await u.ablegen(datei("Juli.csv", [{ ...jahr[1]!, datum: "2025-07-01", betrag: "11,90" }], { von: "20250701" }));
    expect(await u.jahreBuchen([2025])).toMatchObject({ neu: 1, vorhanden: 5, jahre: [{ ergebnis: 68_000 }] });
  });

  it("erkennt dieselbe Buchung aus der Befehlszeile, auch in anderer Zeile und mit GUID, in beide Richtungen", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    await befehlszeile([{ ...papier!, guid: "0f0e0d0c-0b0a-4988-8776-655443322110" }]);
    await u.ablegen(datei("Kanzlei.csv", [umsatz!, papier!]));
    await expect(u.vorschau([2025])).rejects.toThrow(/schon unter der Quelle „Kanzlei“/);
    await u.firma();
    await u.ablegen(datei("Kanzlei.csv", [umsatz!, papier!]));
    await u.jahreBuchen([2025]);
    await expect(befehlszeile([papier!])).rejects.toThrow(/im Journal: Zeile 4 in Kanzlei\.csv/);
    expect(await u.stand()).toMatchObject({ journal: 2 });
  });

  it("dieselbe Quelle, neuer Export mit verschobenen Zeilen: nichts doppelt", async () => {
    const papier = kleinesJahr(2025)[1]!;
    const neu = [{ ...papier, text: "Neu davor" }, papier];
    await befehlszeile([papier]);
    await expect(befehlszeile(neu)).rejects.toThrow(/2025\/zeile-3/);
    // Nur die neue Kennung, ohne die gebuchte im Paket: gleicher Inhalt
    const { paket } = u.paket.datevPaket(datevTestdatei(neu), "Kanzlei");
    await expect(u.buchen.runDatevImport(actor, { ...paket, entries: paket.entries.slice(1) })).rejects.toThrow(/gleichem Datum, Betrag, Beleg und Text/);
    expect(await u.stand()).toMatchObject({ journal: 1 });
  });

  it("BuchhaltungsButler: über den Umzug oder aus dem Archiv gebucht, mit denselben Kennungen", async () => {
    const faelle = { "2025/7": "eu" } as const;
    const nummern = async () => [...(await u.sql`select source, external_id, payload_hash from external_imports order by 2`)];
    await u.archiv.startBuchhaltungsbutlerImport(actor, bhbExport());
    expect(await u.jahreBuchen([2024, 2025], faelle)).toMatchObject({ neu: 7 });
    expect((await u.importieren(bhbExport())).journal).toMatchObject({ neu: 0, vorhanden: 7 });
    const ausArchiv = await nummern();
    await u.firma();
    await u.importieren(bhbExport(), faelle);
    expect(await nummern()).toEqual(ausArchiv);
    expect(await u.vorschau([2024, 2025])).toMatchObject({ ergebnis: { neu: 0, vorhanden: 7 } });
  });

  it("nennt alle Probleme zusammen, auch neben offenen Fällen des § 13b, und bucht nichts", async () => {
    await u.ablegen(
      datei("Kanzlei.csv", [{ betrag: "10,00", bu: "7777", belegfeld1: "A-1", text: "Unklar" }, { wkz: "USD" }, {}, { gegen: k.software, bu: "501" }]),
    );
    const { probleme, rc, ergebnis } = await u.vorschau([2025]);
    expect(probleme.map((p) => p.name)).toEqual(["Zeile 3 in Kanzlei.csv", "Zeile 4 in Kanzlei.csv"]);
    expect(probleme[0]!.buchung).toMatchObject({ amount: 1_000, text: "Unklar", beleg: "A-1" });
    expect([rc[0]!.fall, ergebnis]).toEqual([null, null]);
    await expect(u.journal.archivJournalBuchen(actor, [2025], { faelle: {}, pruefwert: "x:y" })).rejects.toThrow(/nicht übernehmen kann/);
    expect(await u.stand()).toMatchObject({ journal: 0 });
  });

  it("bucht eine Generalumkehr, deren Original in einer anderen Datei des Jahres steht", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    await u.ablegen(datei("Erst.csv", [umsatz!, papier!]), datei("Storno.csv", [{ ...papier!, sh: "S", gu: "1" }]));
    expect(await u.jahreBuchen([2025])).toMatchObject({ neu: 3, jahre: [{ ergebnis: 100_000 }], umsatzsteuer: [{ vorsteuer: 0, zahllast: 19_000 }] });
  });

  describe("Saldenvorträge", () => {
    const vortrag = (jahr: number): StapelZeile => ({ betrag: "500,00", sh: "S", gegen: "9000", datum: `${jahr}-01-01` });
    const eroeffnen = (date: string, bank: string) => {
      const lines = [
        { account: bank, debit: 50_000, credit: 0 },
        { account: "9000", debit: 0, credit: 50_000 },
      ];
      return u.buchhaltung.createManualEntry(actor, { kind: "eroeffnung", date, description: "Eröffnung", lines }, HEUTE);
    };

    it("im ersten Jahr erst nach der Eröffnungsbuchung, und dann nicht doppelt", async () => {
      await u.ablegen(datei("2025.csv", [vortrag(2025), ...kleinesJahr(2025)]));
      expect((await u.vorschau([2025])).probleme).toMatchObject([{ abhilfe: expect.stringContaining("Eröffnungsbuchung") }]);
      await eroeffnen("2025-01-01", k.bank);
      const { ergebnis } = await u.vorschau([2025]);
      expect(ergebnis!.neu).toBe(5);
      // Der Bestand von 500 € zählt genau einmal
      await u.firma();
      await u.ablegen(datei("Ohne.csv", kleinesJahr(2025)));
      expect(ergebnis!.jahre[0]!.aktiva).toBe((await u.vorschau([2025])).ergebnis!.jahre[0]!.aktiva + 50_000);
    });

    it("im Folgejahr trägt Haben vor, mit mitgewähltem oder gebuchtem Vorjahr", async () => {
      await u.ablegen(datei("2024.csv", kleinesJahr(2024), jahreskopf(2024)), datei("2025.csv", [vortrag(2025), ...kleinesJahr(2025)]));
      expect((await u.vorschau([2025])).probleme).toMatchObject([{ abhilfe: expect.stringMatching(/^Wähle das Vorjahr dazu/) }]);
      const beide = await u.vorschau([2024, 2025]);
      await u.jahreBuchen([2024]);
      expect((await u.vorschau([2025])).ergebnis!.jahre).toEqual([beide.ergebnis!.jahre[1]]);
    });

    it("bei abweichendem Wirtschaftsjahr zählen Eröffnung und Vorjahr ab dessen erstem Tag", async () => {
      await u.firma({ beginn: 7, kr: "SKR04" });
      const { bank, buero } = KONTEN.SKR04;
      const jahr = (ab: number, bestand: string) =>
        datei(
          `WJ${ab + 1}.csv`,
          [
            { ...vortrag(ab), betrag: bestand, konto: bank, datum: `${ab}-07-01` },
            { konto: bank, gegen: buero, bu: "9", datum: `${ab + 1}-02-12` },
          ],
          { wjBeginn: `${ab}0701`, bis: `${ab + 1}0630`, skr: "04" },
        );
      await u.ablegen(jahr(2024, "500,00"), jahr(2025, "381,00"));
      expect(await u.journal.archivJournalStand()).toMatchObject([{ jahr: 2025 }, { jahr: 2026 }]);
      expect((await u.vorschau([2025, 2026])).probleme).toHaveLength(1);
      await eroeffnen("2024-07-01", bank);
      // Bank 500 − 119 = 381 und Vorsteuer 19, im Folgejahr noch einmal −119 und +19
      const jahre = [
        { jahr: 2025, ergebnis: -10_000, aktiva: 40_000 },
        { jahr: 2026, ergebnis: -10_000, aktiva: 30_000 },
      ];
      expect(await u.jahreBuchen([2025, 2026])).toMatchObject({ neu: 2, jahre });
    });

    it("im Einzelunternehmen kennt die EÜR keinen Vortrag", async () => {
      await u.firma({ rechtsform: "einzelunternehmen" });
      await u.ablegen(datei("2025.csv", [vortrag(2025), ...kleinesJahr(2025)]));
      expect(await u.vorschau([2025])).toMatchObject({ probleme: [], ergebnis: { neu: 5 } });
    });
  });

  describe("übernommene Anlagen", () => {
    const transporterMitAfa = async () => {
      const anlage = await u.buchhaltung.createAsset(actor, {
        name: "Transporter",
        kind: "kfz",
        method: "linear",
        acquisitionDate: "2024-02-01",
        cost: 120_000,
        usefulLifeMonths: 72,
        openingDate: "2025-01-01",
        openingBookValue: 100_000,
        disposalDate: null,
        note: "",
        privateUse: null,
      });
      await u.buchhaltung.bookDepreciation(actor, 2025, HEUTE);
      return anlage;
    };
    const kauf = (gegen: string) => datei("2024.csv", [{ betrag: "1200,00", gegen, datum: "2024-02-01" }], jahreskopf(2024));

    it("stehen nach dem Buchen ihres Kaufs nicht noch einmal gegen 9000 im Journal", async () => {
      await u.ablegen(kauf("0320"));
      await u.jahreBuchen([2024]);
      const anlage = await transporterMitAfa();
      const [gebucht] = await u.sql`select a.opening_entry_id = x.entry_id as gleich from assets a, external_imports x where a.id = ${anlage.id}`;
      expect(gebucht!.gleich).toBe(true);
      expect(await u.sql`select 1 from journal_lines where account = '9000'`).toHaveLength(0);
    });

    it("sperren den Kauf, wenn Haben sie schon mit dem Restbuchwert eröffnet hat, aber keinen anderen", async () => {
      await transporterMitAfa();
      await u.ablegen(kauf("0410"));
      expect((await u.vorschau([2024])).ergebnis).toMatchObject({ neu: 1 });
      await u.firma();
      await transporterMitAfa();
      await u.ablegen(kauf("0320"));
      await expect(u.vorschau([2024])).rejects.toThrow(/schon mit dem Restbuchwert eröffnet: Transporter/);
    });
  });

  it("gleichzeitige Läufe buchen einen Stapel einmal", async () => {
    await u.ablegen(datei("2025.csv", kleinesJahr(2025)));
    const { pruefwert } = (await u.vorschau([2025])).ergebnis!;
    const laeufe = await Promise.allSettled([1, 2, 3].map(() => u.journal.archivJournalBuchen(actor, [2025], { faelle: {}, pruefwert })));
    expect(laeufe.filter((l) => l.status === "fulfilled")).toHaveLength(1);
    expect(await u.stand()).toMatchObject({ journal: 5 });
  });

  it("mehr als 10.000 Buchungen lehnt Haben ab", async () => {
    await u.ablegen(datei("2025.csv", kleinesJahr(2025)));
    await u.sql`insert into datev_bookings (file_id, row, date, amount, side, account, contra_account, raw)
      select f.id, 100 + i, '2025-05-05', 100, 'H', '1200', '4930', '{}' from archive_files f, generate_series(1, 10000) i`;
    await expect(u.vorschau([2025])).rejects.toThrow(/mehr als 10\.000 Buchungen/);
  });
});
