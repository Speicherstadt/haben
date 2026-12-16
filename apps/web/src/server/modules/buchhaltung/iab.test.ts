import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("IAB im Anlagenverzeichnis (Postgres)", () => {
  let sql: postgres.Sql;
  let iab: typeof import("./iab.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    iab = await import("./iab.ts");
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform)
      values (1, 'Testbetrieb', 'ist', 'SKR03', 'BY', 'einzelunternehmen')`;
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate iab_zuordnungen, iab_abzuege, assets, journal_entries cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("verhindert eine Überschreitung der Bestandsgrenze durch nachträgliche Erfassung eines Vorjahres", async () => {
    const eingabe = { art: "neu" as const, gewinn: 10_000_000, bestandVollstaendig: true };
    await iab.iabErfassen("test-user", { ...eingabe, jahr: 2025, betrag: 18_000_000, kosten: 36_000_000 });
    await expect(iab.iabErfassen("test-user", { ...eingabe, jahr: 2024, betrag: 3_000_000, kosten: 6_000_000 })).rejects.toThrow("Bestandsgrenze für 2025");
    expect(await iab.iabErfassen("test-user", { ...eingabe, jahr: 2024, betrag: 2_000_000, kosten: 4_000_000 })).toMatchObject({
      geprueft: true,
    });
  });

  it("speichert Entwürfe mit offenen Voraussetzungen und übernommene Altbestände", async () => {
    const entwurf = await iab.iabErfassen("test-user", {
      jahr: 2024,
      betrag: 100_000,
      art: "neu",
      kosten: 200_000,
      gewinn: null,
      bestandVollstaendig: false,
    });
    expect(entwurf.geprueft).toBe(false);
    const alt = await iab.iabErfassen("test-user", { jahr: 2024, betrag: 50_000, art: "altbestand" });
    expect(alt.geprueft).toBe(true);
    const neu = await iab.iabErfassen("test-user", {
      jahr: 2024,
      betrag: 80_000,
      art: "neu",
      kosten: 160_000,
      gewinn: 500_000,
      bestandVollstaendig: true,
    });
    expect(neu.geprueft).toBe(true);
    const annual = await import("../jahreserklaerung/annual.ts");
    const jahr = await annual.euerYear(2024);
    expect(jahr.figures.iabAbzug).toBe(80_000);
    expect(jahr.gewinn).toBe(-80_000);
    expect(jahr.offeneIabPruefungen).toBe(1);
  });

  it("verhindert mit einer gemeinsamen Transaktion, dass zwei Anlagen denselben offenen Betrag verbrauchen", async () => {
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const anlagen = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('A', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120),
             ('B', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    const results = await Promise.allSettled(
      anlagen.map(({ id }) => iab.iabZuordnen("test-user", id, { iabId: abzug.id, hinzurechnung: 70_000, herabsetzung: 70_000, nutzungBestaetigt: true })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await iab.iabBestand()).find(({ id }) => id === abzug.id)?.offen).toBe(30_000);
  });

  it("rechnet für die Höchstgrenze im Abzugsjahr keine erst später erfolgte Hinzurechnung ab", async () => {
    const alt = await iab.iabErfassen("test-user", { jahr: 2020, betrag: 19_000_000, art: "altbestand" });
    const [asset] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Vorjahresfall', 'sonstiges', 'linear', '0490', '2023-01-01', 38000000, 120) returning id`;
    await iab.iabZuordnen("test-user", asset!.id, { iabId: alt.id, hinzurechnung: 19_000_000, herabsetzung: 0, nutzungBestaetigt: true });
    await expect(
      iab.iabErfassen("test-user", {
        jahr: 2022,
        betrag: 1_000_001,
        art: "neu",
        kosten: 2_000_002,
        gewinn: 10_000_000,
        bestandVollstaendig: true,
      }),
    ).rejects.toThrow(/Bestandsgrenze/);
  });

  it("weist eine nachträgliche IAB-Herabsetzung mit zu niedrigem Buchwert für die Sonder-AfA zurück", async () => {
    const { updateAsset } = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2024, betrag: 500_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Maschine', 'sonstiges', 'linear', '0490', '2025-01-01', 1000000, 48) returning id`;
    await updateAsset("test-user", anlage!.id, { name: "Maschine", specialDepreciation: [{ year: 2027, amount: 200_000 }] });
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 500_000, herabsetzung: 500_000, nutzungBestaetigt: true }),
    ).rejects.toThrow("Sonder-AfA überschreitet den verfügbaren Buchwert");
    expect(await iab.iabHerabsetzungen([anlage!.id])).toEqual(new Map());
  });

  it("führt Herabsetzung, reguläre AfA und Sonder-AfA bis ins festgeschriebene Journal", async () => {
    const assets = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 2_000_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('IAB-Maschine', 'sonstiges', 'linear', '0490', '2027-01-01', 3000000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, {
      iabId: abzug.id,
      hinzurechnung: 1_500_000,
      herabsetzung: 1_500_000,
      nutzungBestaetigt: true,
    });
    // AfA auf die ursprüngliche Basis wäre 3.000 €, mit IAB sind es 1.500 €.
    expect((await assets.listAssets(2027)).find(({ id }) => id === anlage!.id)?.year).toMatchObject({
      addition: 1_500_000,
      depreciation: 150_000,
      closing: 1_350_000,
    });
    await assets.updateAsset("test-user", anlage!.id, {
      name: "IAB-Maschine",
      specialDepreciation: [{ year: 2027, amount: 600_000 }],
    });
    const { euerYear } = await import("../jahreserklaerung/annual.ts");
    const vorschau = await euerYear(2027);
    expect(vorschau.figures).toMatchObject({ afaBeweglich: 150_000, sonderAfa: 600_000, iabHerabsetzung: 1_500_000, iabHinzurechnungVorZweiJahren: 1_500_000 });
    expect(vorschau.anlagen.find(({ bezeichnung }) => bezeichnung === "IAB-Maschine")).toMatchObject({
      anschaffungskosten: 1_500_000,
      buchwertBeginn: 1_500_000,
      afa: 150_000,
      sonderAfa: 600_000,
      buchwertEnde: 750_000,
    });
    const { db } = await import("../../db/index.ts");
    expect((await assets.listAssets(2027, db, "steuerlich")).find(({ id }) => id === anlage!.id)?.steuerlicheAnschaffungskosten).toBe(1_500_000);
    const { iabAnlagenGewinn, iabAnlagenUeberleitungen } = await import("./assets-auswertung.ts");
    expect(await iabAnlagenGewinn(2027)).toBe(-1_950_000);
    const [ueberleitung] = await iabAnlagenUeberleitungen(2027);
    expect(ueberleitung).toMatchObject({
      asset: { cost: 3_000_000 },
      steuerlicheAnschaffungskosten: 1_500_000,
      differenz: { anfang: 0, zugang: -1_500_000, afa: 450_000, ende: -1_950_000, gewinn: -1_950_000 },
    });
    await assets.bookDepreciation("test-user", 2027, "2027-12-31");
    const zeilen = await sql`select l.account, l.debit, l.credit from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_id = ${anlage!.id}`;
    expect(zeilen).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ account: "4853", debit: 1_500_000 }),
        expect.objectContaining({ account: "4830", debit: 150_000 }),
        expect.objectContaining({ account: "4851", debit: 600_000 }),
      ]),
    );
    await iab.iabZuordnungZuruecknehmen("test-user", anlage!.id, abzug.id);
    expect((await iab.iabBestand()).find((row) => row.id === abzug.id)?.offen).toBe(2_000_000);
    const nachher = await euerYear(2027);
    expect(nachher.figures.iabHerabsetzung).toBeUndefined();
    expect(nachher.figures.afaBeweglich).toBe(300_000);
    const [saldo] = await sql`select sum(l.debit - l.credit)::int as saldo from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_id = ${anlage!.id} and l.account = '4853'`;
    expect(saldo?.saldo).toBe(0);
  });

  it("nimmt eine ungebuchte Zuordnung zurück und gibt ihren Betrag wieder frei", async () => {
    const assets = await import("./assets.ts");
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Ruecknahme', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true });
    await expect(assets.updateAsset("test-user", anlage!.id, { name: "Ruecknahme", disposalDate: "2027-06-30" })).rejects.toThrow("Nutzungsfrist");
    await iab.iabZuordnungZuruecknehmen("test-user", anlage!.id, abzug.id);
    expect((await iab.iabBestand()).find(({ id }) => id === abzug.id)?.offen).toBe(100_000);
    expect((await assets.listAssets(2026)).find(({ id }) => id === anlage!.id)?.year?.addition).toBe(300_000);
    await assets.updateAsset("test-user", anlage!.id, { name: "Ruecknahme", disposalDate: "2027-06-30" });
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 0, nutzungBestaetigt: true }),
    ).rejects.toThrow("Nutzungsfrist");
  });

  it("korrigiert einen verfallenen Rest im Abzugsjahr und behält die verwendete Hinzurechnung", async () => {
    const abzug = await iab.iabErfassen("test-user", {
      jahr: 2025,
      betrag: 2_000_000,
      art: "neu",
      kosten: 4_000_000,
      gewinn: 10_000_000,
      bestandVollstaendig: true,
    });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Restkorrektur', 'sonstiges', 'linear', '0490', '2026-01-01', 3000000, 120) returning id`;
    await iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 1_500_000, herabsetzung: 0, nutzungBestaetigt: true });
    expect(await iab.iabRestZuruecknehmen("test-user", abzug.id)).toBe(500_000);
    expect((await iab.iabEuerWerte(2025)).figures.iabAbzug).toBe(1_500_000);
    expect((await iab.iabEuerWerte(2026)).figures.iabHinzurechnungVorjahr).toBe(1_500_000);
    expect((await iab.iabBestand()).find((row) => row.id === abzug.id)).toMatchObject({ offen: 0, korrektur: 500_000 });
  });
  it("ändert nach dem Jahresabschluss die Steuerwerte einer GmbH nicht stillschweigend", async () => {
    await sql`update company set rechtsform = 'gmbh', versteuerung = 'soll'`;
    const abzug = await iab.iabErfassen("test-user", { jahr: 2025, betrag: 100_000, art: "altbestand" });
    const [anlage] = await sql<{ id: string }[]>`insert into assets (name, kind, method, account, acquisition_date, cost, useful_life_months)
      values ('Geschlossene Anlage', 'sonstiges', 'linear', '0490', '2026-01-01', 300000, 120) returning id`;
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'test-user', true)`;
      await tx`insert into year_closings (year) values (2026)`;
    });
    const vorher = await iab.iabEuerWerte(2026);
    await expect(
      iab.iabZuordnen("test-user", anlage!.id, { iabId: abzug.id, hinzurechnung: 100_000, herabsetzung: 100_000, nutzungBestaetigt: true }),
    ).rejects.toThrow("abgeschlossen");
    expect(await iab.iabEuerWerte(2026)).toEqual(vorher);
  });
});
