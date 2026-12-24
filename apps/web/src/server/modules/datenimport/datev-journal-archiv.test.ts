import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { bhbExport } from "./bhb-testexport.ts";
import { datevStapel, kleinesJahr, KONTEN, type Rahmen, type StapelKopf, type StapelZeile } from "./datev-teststapel.ts";
import type { JournalFaelle } from "./datev-journal.ts";

const actor = "test-user";
const datei = (name: string, zeilen: StapelZeile[], kopf: StapelKopf) => new File([datevStapel(zeilen, kopf) as Uint8Array<ArrayBuffer>], name);

describe.skipIf(!testDatabaseUrl)("DATEV-Stapel aus dem Archiv ins Journal buchen (Postgres)", () => {
  let sql: postgres.Sql;
  let journal: typeof import("./datev-journal-archiv.ts");
  let bhb: typeof import("./bhb-journal.ts");
  let archiv: typeof import("../archiv/index.ts");
  let buchhaltung: typeof import("../buchhaltung/journal.ts");
  let manuell: typeof import("../buchhaltung/manual.ts");
  let anlagen: typeof import("../buchhaltung/index.ts");
  let befehl: typeof import("./datev-buchen.ts");
  let paket: typeof import("./datev-paket.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    journal = await import("./datev-journal-archiv.ts");
    bhb = await import("./bhb-journal.ts");
    archiv = await import("../archiv/index.ts");
    buchhaltung = await import("../buchhaltung/journal.ts");
    manuell = await import("../buchhaltung/manual.ts");
    anlagen = await import("../buchhaltung/index.ts");
    befehl = await import("./datev-buchen.ts");
    paket = await import("./datev-paket.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  const firma = async ({ rechtsform = "gmbh", kr = "SKR03", versteuerung = "soll", beginn = 1 } = {}) => {
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from datev_bookings`;
      await tx`delete from archive_files`;
      await tx`truncate company, year_closings, journal_entries, external_imports, invoices, documents, assets, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports cascade`;
      await tx`set local session_replication_role = origin`;
    });
    await sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland, wirtschaftsjahr_beginn)
      values (1, 'Nordlicht', ${rechtsform}, ${kr}, ${versteuerung}, 'HB', ${beginn})`;
  };
  beforeEach(() => firma());

  const ablegen = async (...dateien: ReturnType<typeof datei>[]) => {
    const ergebnisse = await archiv.archiveUploads(actor, dateien, { kind: "datev", year: null, note: "" });
    expect(ergebnisse.map((r) => r.error).filter(Boolean)).toEqual([]);
  };
  const vorschau = (jahre: number[], faelle: JournalFaelle = {}) => journal.archivJournalVorschau(actor, jahre, faelle);
  const buchen = async (jahre: number[], faelle: JournalFaelle = {}) => {
    const { ergebnis, probleme } = await vorschau(jahre, faelle);
    expect(probleme).toEqual([]);
    return journal.archivJournalBuchen(actor, jahre, { faelle, pruefwert: ergebnis!.pruefwert });
  };
  const anzahl = async () => (await sql`select count(*)::int as n from journal_entries`)[0]!.n as number;
  const befehlszeile = (zeilen: StapelZeile[], kopf: StapelKopf, quelle = "Kanzlei") =>
    befehl.runDatevImport(actor, paket.datevPaket(datevStapel(zeilen, kopf), quelle, {}, "SKR03").paket);
  const gruende = async (zeilen: StapelZeile[], jahr = 2025) => {
    await ablegen(datei("Kanzlei.csv", zeilen, { jahr }));
    return (await vorschau([jahr])).probleme;
  };
  const k = KONTEN.SKR03;

  it.each<[Rahmen, "soll" | "ist"]>([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ])("%s, %s: Vorschau schreibt nichts, danach stehen Ergebnis und Steuer im Journal", async (kr, versteuerung) => {
    await firma({ kr, versteuerung });
    await ablegen(datei("Kanzlei_2025.csv", kleinesJahr(2025, kr), { jahr: 2025, kr }));
    const { ergebnis, rc } = await vorschau([2025]);
    expect(rc).toMatchObject([{ name: "Zeile 5 in Kanzlei_2025.csv", vorschlag: "drittland", gebucht: false }]);
    expect(ergebnis).toMatchObject({ neu: 5, vorhanden: 0, jahre: [{ jahr: 2025, ergebnis: 69_000 }], umsatzsteuer: [{ kz84: 20_000, zahllast: 17_100 }] });
    expect(await anzahl()).toBe(0);
    await journal.archivJournalBuchen(actor, [2025], { faelle: {}, pruefwert: ergebnis!.pruefwert });
    // Auch die zweite, gleiche Kontogebühr desselben Tages
    expect(await anzahl()).toBe(5);
    expect(await vorschau([2025])).toMatchObject({ rc: [{ gebucht: true }], ergebnis: { neu: 0, vorhanden: 5 } });
    expect(await journal.archivJournalStand()).toEqual([{ jahr: 2025, buchungen: 5, gebucht: 5 }]);
  });

  it("nimmt nur, was die Vorschau zeigte", async () => {
    await ablegen(datei("Kanzlei_2025.csv", kleinesJahr(2025), { jahr: 2025 }));
    const { ergebnis } = await vorschau([2025]);
    const { pruefwert } = ergebnis!;
    const id = (await vorschau([2025])).rc[0]!.externalId;
    await expect(journal.archivJournalBuchen(actor, [2025], { faelle: { [id]: "eu" }, pruefwert })).rejects.toThrow(/seit der Vorschau geändert/);
    await expect(journal.archivJournalBuchen(actor, [2024], { faelle: {}, pruefwert })).rejects.toThrow(/Für 2024 liegt kein Buchungsstapel/);
    expect(await anzahl()).toBe(0);
  });

  it("mehrere Stapel eines Jahres: zusammen, und ein später archivierter Zeitraum kommt dazu", async () => {
    const jahr = kleinesJahr(2025);
    await ablegen(
      datei("Januar.csv", jahr.slice(0, 2), { jahr: 2025, bis: "20250228" }),
      datei("Maerz.csv", jahr.slice(2), { jahr: 2025, von: "20250301", bis: "20250331" }),
    );
    expect(await buchen([2025])).toMatchObject({ neu: 5, jahre: [{ ergebnis: 69_000 }] });
    const juli = { ...jahr[1]!, datum: "2025-07-01", betrag: "11,90" };
    await ablegen(datei("Juli.csv", [juli], { jahr: 2025, von: "20250701", bis: "20250731" }));
    expect(await buchen([2025])).toMatchObject({ neu: 1, vorhanden: 5, jahre: [{ ergebnis: 68_000 }] });
  });

  it("erkennt dieselbe Buchung aus der Befehlszeile, auch in anderer Zeile oder mit GUID, in beide Richtungen", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    const guid = { ...papier!, guid: "0f0e0d0c-0b0a-4988-8776-655443322110" };
    await befehlszeile([papier!], { jahr: 2025 });
    await ablegen(datei("Kanzlei.csv", [umsatz!, papier!], { jahr: 2025 }));
    await expect(vorschau([2025])).rejects.toThrow(/schon unter der Quelle „Kanzlei“ im Journal: 2025\/zeile-3/);
    await firma();
    await befehlszeile([guid], { jahr: 2025 }, "Anders");
    await ablegen(datei("Kanzlei.csv", [umsatz!, papier!], { jahr: 2025 }));
    await expect(vorschau([2025])).rejects.toThrow(/schon unter der Quelle „Anders“ im Journal/);
    await firma();
    await ablegen(datei("Kanzlei.csv", [umsatz!, papier!], { jahr: 2025 }));
    await buchen([2025]);
    await expect(befehlszeile([papier!], { jahr: 2025 })).rejects.toThrow(/im Journal: Zeile 4 in Kanzlei\.csv/);
    expect(await anzahl()).toBe(2);
  });

  it("dieselbe Quelle, neuer Export mit verschobenen Zeilen: nichts doppelt", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    await befehlszeile([papier!], { jahr: 2025 });
    await expect(befehlszeile([{ ...umsatz!, betrag: "1,00" }, papier!], { jahr: 2025 })).rejects.toThrow(/2025\/zeile-3/);
    // Nur die neue Kennung, ohne die gebuchte im Paket: gleicher Inhalt
    const rest = paket.datevPaket(datevStapel([{ ...umsatz!, betrag: "1,00" }, papier!], { jahr: 2025 }), "Kanzlei", {}, "SKR03").paket;
    await expect(befehl.runDatevImport(actor, { ...rest, entries: rest.entries.slice(1) })).rejects.toThrow(/gleichem Datum, Betrag, Beleg und Text/);
    expect(await anzahl()).toBe(1);
  });

  it("BuchhaltungsButler: archiviert über den Umzug, gebucht aus dem Archiv und umgekehrt, mit denselben Kennungen", async () => {
    const parts = bhbExport("SKR03");
    await archiv.startBuchhaltungsbutlerImport(actor, parts);
    const faelle = { "2025/7": "eu" } as const;
    expect(await buchen([2024, 2025], faelle)).toMatchObject({ neu: 7, vorhanden: 0 });
    expect((await sql`select distinct source from external_imports`).map((r) => r.source)).toEqual([bhb.BHB_QUELLE]);
    expect(await bhb.bhbJournalVorschau(actor, parts, {})).toMatchObject({ ergebnis: { neu: 0, vorhanden: 7 } });
    const nummern = async () => await sql`select external_id, payload_hash from external_imports order by 1`;
    const ausArchiv = [...(await nummern())];
    await firma();
    const { ergebnis } = await bhb.bhbJournalVorschau(actor, parts, faelle);
    await bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: ergebnis!.pruefwert });
    expect([...(await nummern())]).toEqual(ausArchiv);
    expect(await vorschau([2024, 2025])).toMatchObject({ ergebnis: { neu: 0, vorhanden: 7 } });
  });

  it("nennt alle Probleme zusammen, auch neben offenen Fällen des § 13b, und bucht nichts", async () => {
    const zeile = { konto: k.bank, gegen: k.buero, datum: "2025-05-05" };
    const probleme = await gruende([
      { ...zeile, betrag: "10,00", bu: "7777", nummer: "A-1", text: "Unklar" },
      { ...zeile, betrag: "20,00", wkz: "USD" },
      { ...zeile, betrag: "30,00", gegen: "100001" },
      { ...zeile, betrag: "40,00", gu: "G" },
      { ...zeile, betrag: "50,00", gegen: k.software, bu: "521" },
      { ...zeile, betrag: "60,00", gegen: "9000" },
      { ...zeile, betrag: "70,00", gegen: k.software, bu: "501" },
    ]);
    expect(probleme.map((p) => p.name)).toEqual([3, 4, 5, 6, 7, 8].map((n) => `Zeile ${n} in Kanzlei.csv`));
    expect(probleme[0]).toMatchObject({
      grund: "Steuer nicht eindeutig (Steuerschlüssel 7777).",
      buchung: { date: "2025-05-05", amount: 1_000, text: "Unklar", beleg: "A-1" },
    });
    expect(probleme.map((p) => p.grund.split(/[ ;,]/)[0])).toEqual(["Steuer", "Währung", "Personenkonto", "Generalumkehr", "Schlüssel", "Saldenvortrag"]);
    expect(await vorschau([2025])).toMatchObject({ rc: [{ fall: null }], ergebnis: null });
    await expect(journal.archivJournalBuchen(actor, [2025], { faelle: {}, pruefwert: "x:y" })).rejects.toThrow(/nicht übernehmen kann/);
    expect(await anzahl()).toBe(0);
  });

  it("nennt gesenkte Sätze von 2020 und einen fremden Kontenrahmen, ohne Wörter der Befehlszeile", async () => {
    const gesenkt = await gruende([{ betrag: "119,00", konto: k.bank, gegen: k.buero, bu: "9", datum: "2020-08-01" }], 2020);
    expect(gesenkt).toMatchObject([{ grund: expect.stringContaining("16 und 5 %") }]);
    await firma({ kr: "SKR04" });
    const rahmen = await gruende(kleinesJahr(2025));
    expect(rahmen).toMatchObject([{ name: null, grund: "Kanzlei.csv: Der Stapel ist im Kontenrahmen SKR03, eingestellt ist SKR04." }]);
    expect(JSON.stringify([gesenkt, rahmen])).not.toContain("--");
  });

  it("ohne Kontenrahmen im Kopf gilt der aus den Firmendaten", async () => {
    await firma({ kr: "SKR04" });
    await ablegen(datei("Kanzlei.csv", kleinesJahr(2025, "SKR04"), { jahr: 2025, kr: "" }));
    expect((await vorschau([2025])).ergebnis).toMatchObject({ jahre: [{ ergebnis: 69_000 }] });
  });

  it("bucht eine Generalumkehr, deren Original in einer anderen Datei des Jahres steht", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    await ablegen(datei("Erst.csv", [umsatz!, papier!], { jahr: 2025 }), datei("Storno.csv", [{ ...papier!, sh: "S", gu: "1" }], { jahr: 2025 }));
    expect(await buchen([2025])).toMatchObject({ neu: 3, jahre: [{ ergebnis: 100_000 }], umsatzsteuer: [{ vorsteuer: 0, zahllast: 19_000 }] });
  });

  describe("Saldenvorträge", () => {
    const vortrag = (jahr: number): StapelZeile => ({ betrag: "500,00", sh: "S", konto: k.bank, gegen: "9000", datum: `${jahr}-01-01`, text: "EB-Wert" });

    it("im ersten Jahr erst nach der Eröffnungsbuchung, und dann nicht doppelt", async () => {
      const [problem] = await gruende([vortrag(2025), ...kleinesJahr(2025)]);
      expect(problem!.abhilfe).toContain("Eröffnungsbuchung");
      const lines = [
        { account: k.bank, debit: 50_000, credit: 0 },
        { account: "9000", debit: 0, credit: 50_000 },
      ];
      await manuell.createManualEntry(actor, { kind: "eroeffnung", date: "2025-01-01", description: "Eröffnung", lines }, "2026-12-24");
      const { ergebnis, probleme } = await vorschau([2025]);
      expect(probleme).toEqual([]);
      expect(ergebnis!.hinweise).toContainEqual(expect.stringMatching(/^2025: 1 Saldenvortrag aus dem Stapel bucht Haben nicht/));
      expect(ergebnis!.neu).toBe(5);
      // Der Bestand von 500 € zählt genau einmal
      await firma();
      await ablegen(datei("Ohne.csv", kleinesJahr(2025), { jahr: 2025 }));
      expect(ergebnis!.jahre[0]!.aktiva).toBe((await vorschau([2025])).ergebnis!.jahre[0]!.aktiva + 50_000);
    });

    it("im Folgejahr trägt Haben vor, mit mitgewähltem oder gebuchtem Vorjahr", async () => {
      await ablegen(datei("2024.csv", kleinesJahr(2024), { jahr: 2024 }), datei("2025.csv", [vortrag(2025), ...kleinesJahr(2025)], { jahr: 2025 }));
      const nur2025 = await journal.archivJournalVorschau(actor, [2025], {});
      expect(nur2025.probleme).toMatchObject([{ grund: expect.stringMatching(/^Saldenvortrag/), abhilfe: expect.stringMatching(/^Wähle das Vorjahr dazu/) }]);
      expect((await vorschau([2024])).ergebnis!.hinweise.join()).not.toContain("nicht gebucht");
      const beide = await vorschau([2024, 2025]);
      await buchen([2024]);
      const danach = await vorschau([2025]);
      expect(danach.ergebnis!.jahre).toEqual([beide.ergebnis!.jahre[1]]);
    });

    it("bei abweichendem Wirtschaftsjahr zählen Eröffnung und Vorjahr ab dessen erstem Tag", async () => {
      await firma({ beginn: 7, kr: "SKR04" });
      const { bank, buero } = KONTEN.SKR04;
      const jahr = (ab: number, bestand: string): StapelZeile[] => [
        { ...vortrag(ab), betrag: bestand, konto: bank, datum: `${ab}-07-01` },
        { ...kleinesJahr(ab, "SKR04")[1]!, gegen: buero, datum: `${ab}-08-01` },
      ];
      await ablegen(
        datei("WJ25.csv", jahr(2024, "500,00"), { jahr: 2025, beginn: "20240701", bis: "20250630", kr: "SKR04" }),
        datei("WJ26.csv", jahr(2025, "381,00"), { jahr: 2026, beginn: "20250701", bis: "20260630", kr: "SKR04" }),
      );
      expect((await vorschau([2025, 2026])).probleme).toHaveLength(1);
      const lines = [
        { account: bank, debit: 50_000, credit: 0 },
        { account: "9000", debit: 0, credit: 50_000 },
      ];
      await manuell.createManualEntry(actor, { kind: "eroeffnung", date: "2024-07-01", description: "Eröffnung", lines }, "2026-12-24");
      // Bank 500 − 119 = 381 und Vorsteuer 19, im Folgejahr noch einmal −119 und +19
      const jahre = [
        { jahr: 2025, ergebnis: -10_000, aktiva: 40_000 },
        { jahr: 2026, ergebnis: -10_000, aktiva: 30_000 },
      ];
      expect(await buchen([2025, 2026])).toMatchObject({ neu: 2, jahre });
    });

    it("im Einzelunternehmen kennt die EÜR keinen Vortrag", async () => {
      await firma({ rechtsform: "einzelunternehmen" });
      expect(await gruende([vortrag(2025), ...kleinesJahr(2025)])).toEqual([]);
      expect((await vorschau([2025])).ergebnis!.hinweise).toContainEqual(expect.stringContaining("die EÜR kennt keine Anfangsbestände"));
    });
  });

  it("nennt, was ohne Wirkung auf die Zahlen wegbleibt: Betrag 0 und Kostenstellen", async () => {
    const [umsatz, papier] = kleinesJahr(2025);
    await ablegen(datei("2025.csv", [umsatz!, { ...papier!, kost: "K7" }, { ...papier!, betrag: "0,00", bu: "" }], { jahr: 2025 }));
    const { ergebnis } = await vorschau([2025]);
    expect(ergebnis!.neu).toBe(2);
    expect(ergebnis!.hinweise).toEqual(
      expect.arrayContaining(["2025: 1 Buchung mit Betrag 0 bucht Haben nicht.", expect.stringMatching(/^1 Buchung trägt eine Kostenstelle/)]),
    );
  });

  it("weist auf ein älteres Jahr hin, das ungebucht im Archiv liegt", async () => {
    await ablegen(datei("2024.csv", kleinesJahr(2024), { jahr: 2024 }), datei("2025.csv", kleinesJahr(2025), { jahr: 2025 }));
    expect((await vorschau([2025])).ergebnis!.hinweise[0]).toMatch(/^Im Archiv, aber nicht gebucht: 2024\./);
  });

  it("zählt das Geschäftsjahr nach dem Beginn des Wirtschaftsjahres", async () => {
    await firma({ beginn: 7 });
    const zeilen = [kleinesJahr(2024)[1]!, kleinesJahr(2025)[1]!].map((z, i) => ({ ...z, datum: i === 0 ? "2024-08-01" : "2025-02-12" }));
    await ablegen(datei("2025.csv", zeilen, { jahr: 2025, beginn: "20240701", bis: "20250630" }));
    expect(await journal.archivJournalStand()).toEqual([{ jahr: 2025, buchungen: 2, gebucht: 0 }]);
    expect(await buchen([2025])).toMatchObject({ neu: 2, jahre: [{ jahr: 2025, ergebnis: -20_000 }] });
  });

  it("bucht kein Jahr vor einem schon abgeschlossenen und keinen Umsatz auf Ziel bei Ist", async () => {
    await ablegen(datei("2024.csv", kleinesJahr(2024), { jahr: 2024 }));
    await sql`insert into year_closings (year) values (2025)`;
    await expect(vorschau([2024])).rejects.toThrow(/Geschäftsjahr 2025 ist schon abgeschlossen.*Zeile 3 in 2024\.csv/s);
    await firma({ versteuerung: "ist" });
    await ablegen(datei("2025.csv", [{ ...kleinesJahr(2025)[0]!, konto: k.debitor }], { jahr: 2025 }));
    await expect(vorschau([2025])).rejects.toThrow(/Bei Ist-Versteuerung.*Zeile 3 in 2025\.csv/s);
  });

  it("Eröffnung aus dem Stapel und Buchen des Stapels schließen sich aus", async () => {
    const kapital: StapelZeile = { betrag: "25000,00", sh: "S", konto: k.bank, gegen: k.kapital, datum: "2025-01-02" };
    await ablegen(datei("2025.csv", [kapital, ...kleinesJahr(2025)], { jahr: 2025 }));
    const vorschlag = (await archiv.datevEroeffnung("2026-12-24"))!;
    await archiv.bookDatevEroeffnung(actor, { year: 2026, fingerprint: vorschlag.fingerprint }, "2026-12-24");
    await expect(vorschau([2025])).rejects.toThrow(/Die Bücher beginnen am 01\.01\.2026 mit der Eröffnung/);
  });

  const transporterMitAfa = async () => {
    const anlage = await anlagen.createAsset(actor, {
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
    await anlagen.bookDepreciation(actor, 2025, "2026-12-24");
    return anlage;
  };

  it("eine übernommene Anlage aus einem gebuchten Jahr steht nicht noch einmal gegen 9000 im Journal", async () => {
    const kauf: StapelZeile = { betrag: "1200,00", konto: k.bank, gegen: "0320", datum: "2024-02-01", text: "Transporter" };
    await ablegen(datei("2024.csv", [kauf], { jahr: 2024 }));
    await buchen([2024]);
    const anlage = await transporterMitAfa();
    const [{ entryId } = { entryId: null }] = await sql`select entry_id as "entryId" from external_imports`;
    expect((await sql`select opening_entry_id from assets where id = ${anlage.id}`)[0]!.opening_entry_id).toBe(entryId);
    expect(await sql`select 1 from journal_lines where account = '9000'`).toHaveLength(0);
  });

  it("bucht den Kauf einer Anlage nicht, die Haben schon mit dem Restbuchwert eröffnet hat, aber den einer anderen", async () => {
    await transporterMitAfa();
    const kauf: StapelZeile = { betrag: "1200,00", konto: k.bank, gegen: "0410", datum: "2024-02-01", text: "Kauf" };
    await ablegen(datei("Schreibtisch.csv", [kauf], { jahr: 2024 }));
    expect((await vorschau([2024])).ergebnis).toMatchObject({ neu: 1 });
    await firma();
    await transporterMitAfa();
    await ablegen(datei("Transporter.csv", [{ ...kauf, gegen: "0320" }], { jahr: 2024 }));
    await expect(vorschau([2024])).rejects.toThrow(/schon mit dem Restbuchwert eröffnet: Transporter/);
  });

  describe("offene Posten", () => {
    const aufZiel = (jahr: number): StapelZeile => ({ ...kleinesJahr(jahr)[0]!, konto: k.debitor });
    // let: der Lauf, zu dem die Belege gehören, je Test neu
    let lauf = "";
    beforeEach(async () => {
      lauf = (await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`)[0]!.id as string;
    });
    const beleg = async (direction: string, number = "RE-2025-1", source = "lexoffice", gross = 119_000, raw = {}) =>
      (
        await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status, contact_name, currency, net, tax, gross, taxes, categories, raw)
          values (${source}, gen_random_uuid()::text, ${lauf}, ${direction === "einnahme" ? "invoice" : "purchaseinvoice"}, ${direction}, ${number}, '2025-02-10', '2025-03-10', 'open', 'Musterkunde GmbH', 'EUR',
            ${Math.round(gross / 1.19)}, ${gross - Math.round(gross / 1.19)}, ${gross}, '[]', '[]', ${JSON.stringify(raw)}::jsonb) returning id`
      )[0]!.id as string;

    it("ein gebuchter Stapel sperrt die Übernahme desselben Jahres, aber nur für seine Seite", async () => {
      const kunde = await beleg("einnahme");
      const lieferant = await beleg("ausgabe", "L-1");
      await ablegen(datei("2025.csv", [aufZiel(2025)], { jahr: 2025 }));
      await buchen([2025]);
      const posten = await archiv.openLegacyItems("2025-12-31");
      const sperre = (id: string) => posten.find((p) => p.id === id)?.blocker ?? "";
      expect(sperre(kunde)).toMatch(/aus dem DATEV-Stapel gebucht/);
      expect(sperre(lieferant)).not.toMatch(/aus dem DATEV-Stapel gebucht/);
      await expect(archiv.takeOverLegacyItem(actor, kunde, "2025-12-31")).rejects.toThrow(/aus dem DATEV-Stapel gebucht/);
    });

    it("ein übernommener Posten sperrt das Buchen des Jahres, in dem der Stapel ihn enthält", async () => {
      const lieferant = await beleg("ausgabe", "L-1");
      await sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`insert into documents (sha256, filename, mime_type, size, net, tax, gross, document_date, lexoffice_voucher_id)
          values ('l1', 'l1.pdf', 'application/pdf', 1, 10000, 1900, 11900, '2025-02-10', ${lieferant})`;
      });
      await ablegen(datei("2025.csv", [{ ...kleinesJahr(2025)[1]!, konto: k.kreditor }], { jahr: 2025 }));
      const meldung = await vorschau([2025]).catch((e: Error) => e.message);
      expect(meldung).toMatch(/schon einzeln übernommen: L-1/);
      // Einen Beleg aus dem alten Programm storniert Haben nicht, und eine Stornorechnung minderte Umsatz und Steuer
      expect(meldung).not.toMatch(/stornier/i);
    });

    it("verlinkt über den Beleglink, wenn der Umzug den Beleg mit derselben GUID abgelegt hat", async () => {
      const guid = "0f0e0d0c-0b0a-4988-8776-655443322110";
      const id = await beleg("ausgabe", "X", "accountable", 1, { guid: guid.toUpperCase() });
      await ablegen(datei("2025.csv", [{ ...kleinesJahr(2025)[1]!, beleglink: guid }], { jahr: 2025 }));
      await buchen([2025]);
      expect(await buchhaltung.buchungenZumArchivbeleg(id)).toHaveLength(1);
    });

    it("verlinkt den Beleg nur, wenn Nummer und Betrag oder Datum eindeutig passen", async () => {
      const treffer = await beleg("ausgabe", "4711", "lexoffice", 11_900);
      await beleg("ausgabe", "INV-9", "lexoffice", 99_900);
      await ablegen(datei("2025.csv", kleinesJahr(2025), { jahr: 2025 }));
      await buchen([2025]);
      const verweise = async () => {
        const importe = await sql`select id, payload->>'description' as text from external_imports order by payload->>'date', external_id`;
        const verweis = await buchhaltung.herkunftVerweise(importe.map((r) => ({ sourceType: "import", sourceId: r.id as string })));
        return importe.filter((r) => verweis({ sourceType: "import", sourceId: r.id as string }).voucherId).map((r) => r.text);
      };
      // „INV-9“ passt weder im Betrag noch im Datum
      expect(await verweise()).toEqual(["Papierhaus"]);
      expect(await buchhaltung.buchungenZumArchivbeleg(treffer)).toHaveLength(1);
      await beleg("ausgabe", " 04711", "lexoffice", 11_900);
      expect(await verweise()).toEqual([]);
      expect(await buchhaltung.buchungenZumArchivbeleg(treffer)).toEqual([]);
    });
  });
});
