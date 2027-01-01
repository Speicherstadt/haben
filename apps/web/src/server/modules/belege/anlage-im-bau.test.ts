import { germanDay } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { DocumentInput } from "./beleg-schema.ts";

/*
 * Anlage im Bau (#3466), Beispiel aus dem Issue: Rechnungen über 10.000 € (März 2026), 5.000 € (Juni 2026) und 3.000 €
 * (September 2026) für einen Spezialanhänger, fertig im Februar 2027, linear über 6 Jahre. Bis zur Fertigstellung stehen die
 * Kosten auf dem Konto im Bau, ohne AfA und ohne Zeile in der AVEÜR; danach 2.750 € AfA 2027, je 3.000 € bis 2032 und 250 €
 * 2033. Den Rechenweg prüft packages/core/src/afa-herstellung.test.ts.
 */

type Angaben = NonNullable<DocumentInput["asset"]>;
type Position = NonNullable<DocumentInput["positions"]>[number];

const ANHAENGER: Angaben = { name: "Spezialanhänger", kind: "transport", method: "linear", usefulLifeMonths: 72, underConstruction: true };
const FERTIG = { date: "2027-02-15", kind: "transport", method: "linear", usefulLifeMonths: 72 } as const;
const SPAETER = "2034-01-15";
const AFA = [
  [2027, 275_000],
  [2028, 300_000],
  [2029, 300_000],
  [2030, 300_000],
  [2031, 300_000],
  [2032, 300_000],
  [2033, 25_000],
];

describe.skipIf(!testDatabaseUrl)("Anlage im Bau (Postgres, #3466)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("./documents.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let iab: typeof import("../buchhaltung/iab.ts");
  let ebilanz: typeof import("../jahreserklaerung/ebilanz.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let figuren: typeof import("../jahreserklaerung/euer-figuren.ts");
  let exporte: typeof import("../archiv/export-bookings.ts");
  const actor = "anlage-im-bau";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    iab = await import("../buchhaltung/iab.ts");
    ebilanz = await import("../jahreserklaerung/ebilanz.ts");
    stammdaten = await import("../stammdaten/index.ts");
    figuren = await import("../jahreserklaerung/euer-figuren.ts");
    exporte = await import("../archiv/export-bookings.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04" = "SKR03", { art = "ist", rechtsform = "einzelunternehmen" } = {}) {
    await leeren(
      sql,
    )`truncate audit_log, audit_chain, kleinunternehmer_changes, document_cancellations, vat_returns, write_offs, allocations, bank_transactions, bank_imports, bank_accounts,
      cash_entries, iab_zuordnungen, iab_abzuege, asset_additions, asset_depreciations, assets, journal_lines, journal_entries, document_splits,
      document_amounts, documents, cost_centers, betriebe, year_closings, company cascade`;
    await sql`insert into company(id,name,strasse,plz,ort,email,steuernummer,bundesland,versteuerung,kontenrahmen,kleinunternehmer,rechtsform)
      values(1,'Testfirma','Testweg 1','93047','Regensburg','test@example.com','198/113/10010','BY',${art},${kontenrahmen},false,${rechtsform})`;
  }

  const position = (net: number): Position => ({
    category: "anlage",
    taxRate: 1900 as Position["taxRate"],
    net: net as Position["net"],
    description: "",
    assetNumber: null,
  });

  async function gebucht(datum: string, net: number, asset: Angaben) {
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ++seq % 256, seq >> 8, 66]),
      filename: `bau-${seq}.jpg`,
    });
    await documents.updateDocument(actor, id, {
      ...{ supplierName: "Fahrzeugbau GmbH", supplierUstId: "", invoiceNumber: `B-${seq}`, documentDate: datum, dueDate: null, payment: "bank", note: "" },
      ...{ asset, amounts: [], positions: [position(net)] },
    });
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Angaben, wie sie das Formular für eine vorhandene Anlage schickt; Art, Methode und „im Bau“ kommen vom Server */
  const zu = (assetId: string): Angaben => ({ name: "egal", kind: "edv", method: "digital", usefulLifeMonths: null, assetId });

  /** Die drei Rechnungen des Beispiels; die Anlage entsteht mit der ersten */
  async function imBau() {
    const erste = await gebucht("2026-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    const belege = [erste, await gebucht("2026-06-10", 500_000, zu(row!.id)), await gebucht("2026-09-20", 300_000, zu(row!.id))];
    return { id: row!.id, belege };
  }

  const saldo = async (konto: string, bis: string) =>
    (
      await sql<{ s: number }[]>`select coalesce(sum(l.debit - l.credit), 0)::int as s from journal_lines l join journal_entries e on e.id = l.entry_id
        where l.account = ${konto} and e.date <= ${bis}`
    )[0]!.s;
  const zeileIm = async (id: string, jahr: number) => (await buchhaltung.listAssets(jahr)).find((a) => a.id === id)!;
  const afaJeJahr = async (id: string) =>
    (await sql<{ year: number; depreciation: number }[]>`select year, depreciation from asset_depreciations where asset_id = ${id} order by year`).map((r) => [
      r.year,
      r.depreciation,
    ]);

  it.each([
    ["SKR03", "0498", "0380", "1576", "ist", "einzelunternehmen"],
    ["SKR04", "0785", "0560", "1406", "soll", "einzelunternehmen"],
  ] as const)(
    "%s, %s: Konto im Bau, Vorsteuer je Beleg, Umbuchung ohne Gewinnwirkung, AfA ab Fertigstellung",
    async (kontenrahmen, bauKonto, anlageKonto, vorsteuer, art, rechtsform) => {
      await reset(kontenrahmen, { art, rechtsform });
      const { id, belege } = await imBau();
      const zeilen = await sql`select e.date, l.account, l.debit from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_id in ${sql(belege)} and l.debit > 0 order by e.date, l.account`;
      // Vorsteuer im Zeitraum des Belegs wie bei jeder Anschaffung (§ 15 Abs. 1 UStG)
      expect(zeilen).toEqual(
        [
          ["2026-03-05", 1_000_000, 190_000],
          ["2026-06-10", 500_000, 95_000],
          ["2026-09-20", 300_000, 57_000],
        ].flatMap(([date, netto, steuer]) =>
          [
            { date, account: bauKonto, debit: netto },
            { date, account: vorsteuer, debit: steuer },
          ].sort((a, b) => a.account.localeCompare(b.account)),
        ),
      );

      const imJahr2026 = await zeileIm(id, 2026);
      expect(imJahr2026).toMatchObject({ account: bauKonto, construction: { opening: 0, addition: 1_800_000, closing: 1_800_000 }, closing: 1_800_000 });
      expect(imJahr2026).toMatchObject({ year: null, schedule: [], pending: false, afaPlanFehler: null });
      // Nichts zu buchen: Die Anlage im Bau hat noch keinen Plan
      await expect(buchhaltung.bookDepreciation(actor, 2026, SPAETER)).rejects.toThrow(/keine AfA \(mehr\) zu buchen/);
      expect(await afaJeJahr(id)).toEqual([]);
      expect(await buchhaltung.depreciationForEuer(2026)).toMatchObject({ afa: 0 });
      // Lesart A (docs/anlagen.md): In der AVEÜR erst im Jahr der Fertigstellung
      expect(figuren.aveuerAnlagen(await buchhaltung.listAssets(2026))).toEqual([]);
      expect(await saldo(bauKonto, "2026-12-31")).toBe(1_800_000);

      await expect(buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-08-31" })).rejects.toThrow(/vor den letzten Kosten vom 20\.09\.2026/);
      await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
      expect(
        await sql`select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
        where e.date = '2027-02-15' and e.source_type = 'asset' order by l.account`,
      ).toEqual(
        [
          { account: anlageKonto, debit: 1_800_000, credit: 0 },
          { account: bauKonto, debit: 0, credit: 1_800_000 },
        ].sort((a, b) => a.account.localeCompare(b.account)),
      );
      expect(await saldo(bauKonto, SPAETER)).toBe(0);
      // Das Verzeichnis 2026 bleibt, wie es war
      expect(await zeileIm(id, 2026)).toMatchObject({ account: bauKonto, construction: { closing: 1_800_000 }, year: null });

      for (let jahr = 2027; jahr <= 2033; jahr++) await buchhaltung.bookDepreciation(actor, jahr, SPAETER);
      expect(await afaJeJahr(id)).toEqual(AFA);
      expect(await saldo(anlageKonto, SPAETER)).toBe(0);
      expect(figuren.aveuerAnlagen(await buchhaltung.listAssets(2027))).toMatchObject([
        {
          bezeichnung: "Spezialanhänger",
          anschaffung: "2027-02-15",
          anschaffungskosten: 1_800_000,
          buchwertBeginn: 1_800_000,
          afa: 275_000,
          buchwertEnde: 1_525_000,
        },
      ]);
      await expect(buchhaltung.completeAsset(actor, id, FERTIG, SPAETER)).rejects.toThrow(/nicht im Bau/);
    },
  );

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)(
    "%s, %s: Die Vorsteuer jedes Belegs steht in Kennzahl 66 der Voranmeldung seines Monats, die Fertigstellung ändert sie nicht",
    async (kontenrahmen, art) => {
      await reset(kontenrahmen, { art });
      const { id } = await imBau();
      await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
      const { computeVatFigures } = await import("../umsatzsteuer/vat-figures.ts");
      const kz66 = async (year: number, month: number) => (await computeVatFigures({ year, month })).kz66;
      // 19 % von 10.000 €, 5.000 € und 3.000 €
      expect([await kz66(2026, 3), await kz66(2026, 6), await kz66(2026, 9), await kz66(2027, 2)]).toEqual([190_000, 95_000, 57_000, 0]);
    },
  );

  it("nimmt weitere Kosten bis zur Fertigstellung an, danach nur spätere; im Bau keine Sonder-AfA, kein Abgang, keine Privatnutzung", async () => {
    await reset();
    await expect(gebucht("2026-02-01", 50_000, { ...ANHAENGER, method: "gwg", usefulLifeMonths: null })).rejects.toThrow(/nicht als GWG/);
    const { id } = await imBau();
    // Verzeichnis und Anlagenspiegel beginnen mit den ersten Kosten; eine ältere Rechnung kommt nicht mehr dazu
    await expect(gebucht("2026-03-04", 50_000, zu(id))).rejects.toThrow(/vor den ersten Kosten der Anlage vom 05\.03\.2026/);
    // Bis zur Fertigstellung weder Sonder-AfA noch Abgang noch Privatnutzung (updateAsset)
    const imBauNicht = /keine Sonder-AfA, keinen Abgang und keine Privatnutzung/;
    await expect(buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger", specialDepreciation: [{ year: 2026, amount: 10_000 }] })).rejects.toThrow(
      imBauNicht,
    );
    await expect(buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger", disposalDate: "2026-12-01" })).rejects.toThrow(imBauNicht);
    const fahrrad = { vehicle: "fahrrad", listPrice: 300_000, vat: true, withCostDeduction: false } as const;
    await expect(buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger", privateUse: fahrrad })).rejects.toThrow(imBauNicht);
    await buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger mit Kran" });
    await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
    await expect(gebucht("2027-02-10", 20_000, zu(id))).rejects.toThrow(/fertiggestellt/);
    await gebucht("2028-04-01", 20_000, zu(id));
    expect((await zeileIm(id, 2028)).anschaffungskosten).toBe(1_820_000);
  });

  it("Auswahl am Beleg: nennt die Anlage im Bau als solche, am gebuchten Beleg die gewählte", async () => {
    await reset();
    const { id, belege } = await imBau();
    const wahl = async (beleg: string, gebuchtJa: boolean) =>
      (await buchhaltung.documentPageAssets(beleg, gebuchtJa)).vorhandeneAnlagen.map(({ id, herstellung, imBau }) => ({ id, herstellung, imBau }));
    expect(await wahl(belege[2]!, false)).toEqual([{ id, herstellung: true, imBau: true }]);
    // Für den Satz am Feld des gebuchten Belegs; vorher kam dort nichts
    expect(await wahl(belege[1]!, true)).toEqual([{ id, herstellung: true, imBau: true }]);
    await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
    expect(await wahl(belege[1]!, true)).toEqual([{ id, herstellung: true, imBau: false }]);
  });

  /** Die Zeile der Anlage im Anlagenverzeichnis des Jahresexports */
  async function exportZeile(jahr: number, id: string) {
    for await (const datei of exporte.bookingFiles(jahr, false)) {
      if (datei.path !== "anlagen/anlagenverzeichnis.csv") continue;
      return new TextDecoder()
        .decode(datei.content as Uint8Array)
        .trim()
        .split(/\r?\n/)
        .find((zeile) => zeile.includes(id));
    }
    throw new Error("Anlagenverzeichnis fehlt im Export");
  }

  it("Jahresexport 2026: Die Anlage im Bau steht mit ihren Kosten im Anlagenverzeichnis, auch nach der Fertigstellung", async () => {
    await reset();
    const { id } = await imBau();
    const vorher = await exportZeile(2026, id);
    // Art und Nutzungsdauer stehen erst mit der Fertigstellung fest
    expect(vorher).toMatch(/^"?Spezialanhänger"?;;im Bau;0498;2026-03-05;18000,00;;;;/);
    const verzeichnis = await zeileIm(id, 2026);
    await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
    expect(await exportZeile(2026, id)).toBe(vorher);
    expect(await zeileIm(id, 2026)).toMatchObject({ acquisitionDate: "2026-03-05", account: "0498", anschaffungskosten: 1_800_000 });
    expect((await zeileIm(id, 2026)).acquisitionDate).toBe(verzeichnis.acquisitionDate);
    expect(await exportZeile(2027, id)).toContain(
      ";Sonstige Transportmittel (z. B. Anhänger, Lastenrad, Boot);Linear über die Nutzungsdauer;0380;2027-02-15;18000,00;72;",
    );
  });

  it("GmbH: Die E-Bilanz zeigt die Kosten unter Anlagen im Bau und die Fertigstellung als Umbuchung", async () => {
    await reset("SKR04", { art: "soll", rechtsform: "gmbh" });
    const { id } = await imBau();
    const spiegel = async (jahr: number) => (await ebilanz.ebilanzDaten(jahr, await stammdaten.loadCompany())).daten.anlagen;
    const IM_BAU = "bs.ass.fixAss.tan.inConstrAdvPaym.equipmUnderConstr";
    expect(await spiegel(2026)).toEqual([{ position: IM_BAU, akAnfang: 0, zugaenge: 1_800_000, abgaenge: 0, afaAnfang: 0, afaJahr: 0, afaAbgaenge: 0 }]);
    await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
    expect(await spiegel(2026)).toEqual([{ position: IM_BAU, akAnfang: 0, zugaenge: 1_800_000, abgaenge: 0, afaAnfang: 0, afaJahr: 0, afaAbgaenge: 0 }]);
    const im2027 = await spiegel(2027);
    expect(im2027).toContainEqual({
      position: IM_BAU,
      akAnfang: 1_800_000,
      zugaenge: 0,
      abgaenge: 0,
      umbuchungen: -1_800_000,
      afaAnfang: 0,
      afaJahr: 0,
      afaAbgaenge: 0,
    });
    expect(im2027).toContainEqual(expect.objectContaining({ akAnfang: 0, zugaenge: 0, umbuchungen: 1_800_000, afaAnfang: 0, afaJahr: 275_000 }));
  });

  it("GmbH: Fertigstellung im Jahr der Kosten, die Umbuchung hebt die Zugänge im Bau im selben Jahr auf", async () => {
    await reset("SKR04", { art: "soll", rechtsform: "gmbh" });
    const { id } = await imBau();
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-11-01" }, SPAETER);
    const spiegel = (await ebilanz.ebilanzDaten(2026, await stammdaten.loadCompany())).daten.anlagen;
    const leer = { abgaenge: 0, afaAnfang: 0, afaAbgaenge: 0 };
    expect(spiegel).toEqual([
      { position: "bs.ass.fixAss.tan.inConstrAdvPaym.equipmUnderConstr", akAnfang: 0, zugaenge: 1_800_000, umbuchungen: -1_800_000, afaJahr: 0, ...leer },
      // November und Dezember: 18.000 € / 72 × 2
      { position: "bs.ass.fixAss.tan.otherEquipm.otherTransportMeans", akAnfang: 0, zugaenge: 0, umbuchungen: 1_800_000, afaJahr: 50_000, ...leer },
    ]);
    expect(await zeileIm(id, 2026)).toMatchObject({ account: "0560", acquisitionDate: "2026-11-01", construction: null });
  });

  it("Wirtschaftsjahr ab Juli: Kosten in zwei Wirtschaftsjahren, Umbuchung und AfA im Wirtschaftsjahr der Fertigstellung", async () => {
    await reset("SKR04", { art: "soll", rechtsform: "gmbh" });
    await sql`update company set wirtschaftsjahr_beginn = 7`;
    const { id } = await imBau();
    await buchhaltung.completeAsset(actor, id, FERTIG, SPAETER);
    const spiegel = async (jahr: number) => (await ebilanz.ebilanzDaten(jahr, await stammdaten.loadCompany())).daten.anlagen;
    const IM_BAU = "bs.ass.fixAss.tan.inConstrAdvPaym.equipmUnderConstr";
    const leer = { abgaenge: 0, afaAnfang: 0, afaAbgaenge: 0 };
    // Juli 2025 bis Juni 2026: März und Juni
    expect(await spiegel(2026)).toEqual([{ position: IM_BAU, akAnfang: 0, zugaenge: 1_500_000, afaJahr: 0, ...leer }]);
    expect(await zeileIm(id, 2026)).toMatchObject({ account: "0785", acquisitionDate: "2026-03-05", construction: { closing: 1_500_000 } });
    // Juli 2026 bis Juni 2027: September, Fertigstellung im Februar, AfA Februar bis Juni (18.000 € / 72 × 5)
    expect(await spiegel(2027)).toEqual([
      { position: IM_BAU, akAnfang: 1_500_000, zugaenge: 300_000, umbuchungen: -1_800_000, afaJahr: 0, ...leer },
      { position: "bs.ass.fixAss.tan.otherEquipm.otherTransportMeans", akAnfang: 0, zugaenge: 0, umbuchungen: 1_800_000, afaJahr: 125_000, ...leer },
    ]);
  });

  it("IAB: Zuordnung im Bau, Hinzurechnung und Herabsetzung im Jahr der Fertigstellung, AfA auf die herabgesetzte Basis", async () => {
    await reset();
    const erste = await gebucht("2026-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    const id = row!.id;
    const abzug = await iab.iabErfassen(actor, { jahr: 2026, betrag: 900_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 900_000, herabsetzung: 900_000, nutzungBestaetigt: true });
    // Die Sperre „IAB und nachträgliche Kosten nicht zusammen“ gilt im Bau nicht
    await gebucht("2026-06-10", 500_000, zu(id));
    await gebucht("2026-09-20", 300_000, zu(id));
    expect((await iab.iabEuerWerte(2026)).figures).toEqual({});
    expect((await iab.iabBestand(undefined, 2026)).find((r) => r.id === abzug.id)!.offen).toBe(900_000);
    await expect(buchhaltung.bookDepreciation(actor, 2026, SPAETER)).rejects.toThrow(/keine AfA \(mehr\) zu buchen/);

    // Fertiggestellt in der Frist des Abzugs 2026 (bis 2029), eingetragen kurz danach
    await buchhaltung.completeAsset(actor, id, FERTIG, "2027-03-01");
    expect((await iab.iabEuerWerte(2027)).figures).toMatchObject({ iabHinzurechnungVorjahr: 900_000, iabHerabsetzung: 900_000 });
    // Im Verzeichnis 2026 noch ohne Herabsetzung, 2027 mit
    expect((await zeileIm(id, 2026)).steuerlicheAnschaffungskosten).toBe(1_800_000);
    expect((await zeileIm(id, 2027)).steuerlicheAnschaffungskosten).toBe(900_000);
    for (let jahr = 2027; jahr <= 2033; jahr++) await buchhaltung.bookDepreciation(actor, jahr, SPAETER);
    // Herabsetzung nach § 7g Abs. 2 Satz 2 EStG im Jahr der Fertigstellung (SKR03 4853)
    expect(await saldo("4853", "2026-12-31")).toBe(0);
    expect(await saldo("4853", "2027-12-31")).toBe(900_000);
    expect(await afaJeJahr(id)).toEqual([
      [2027, 137_500],
      [2028, 150_000],
      [2029, 150_000],
      [2030, 150_000],
      [2031, 150_000],
      [2032, 150_000],
      [2033, 12_500],
    ]);
    expect(await saldo("0380", SPAETER)).toBe(0);
  });

  it("abgebrochener Bau: fertigstellen und am selben Tag abgehen, die Kosten werden Aufwand", async () => {
    await reset();
    const { id } = await imBau();
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-10-15" }, SPAETER);
    await buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger", disposalDate: "2026-10-15" });
    expect((await zeileIm(id, 2026)).year).toMatchObject({ addition: 1_800_000, depreciation: 25_000, disposal: 1_775_000, closing: 0 });
  });

  it("Sammelposten im Jahr: Eine Anlage im Bau mit Kosten im Rahmen des Sammelpostens zählt nicht als anders abgesetzt", async () => {
    await reset();
    const { sammelpostenMischungImJahr } = await import("../jahreserklaerung/sammelposten-mischung.ts");
    await gebucht("2026-02-02", 50_000, { name: "Regal", kind: "buero", method: "sammelposten", usefulLifeMonths: null });
    await gebucht("2026-03-05", 80_000, ANHAENGER);
    const namen = (await buchhaltung.sammelpostenAnschaffungen(2026)).map((a) => (a as { name: string }).name);
    expect({ namen, mischungen: await sammelpostenMischungImJahr(2026) }).toEqual({ namen: ["Regal"], mischungen: [] });
  });

  it("lehnt eine Fertigstellung in der Zukunft ab", async () => {
    await reset();
    const { id } = await imBau();
    await expect(buchhaltung.completeAsset(actor, id, FERTIG, "2027-02-14")).rejects.toThrow(/Fertigstellung liegt in der Zukunft/);
    await buchhaltung.completeAsset(actor, id, FERTIG, "2027-02-15");
  });

  it("lehnt beim Fertigstellen die AfA für Elektrofahrzeuge ab (§ 7 Abs. 2a EStG: nur angeschaffte)", async () => {
    await reset();
    const { id } = await imBau();
    await expect(buchhaltung.completeAsset(actor, id, { ...FERTIG, kind: "kfz", method: "elektro", usefulLifeMonths: null }, SPAETER)).rejects.toThrow(
      /§ 7 Abs\. 2a EStG\) gibt es nur für angeschaffte Fahrzeuge/,
    );
    expect((await zeileIm(id, 2027)).completionDate).toBeNull();
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, kind: "kfz", method: "degressiv", usefulLifeMonths: 72 }, SPAETER);
  });

  it("nimmt die AfA für Elektrofahrzeuge auch nach der Fertigstellung nicht an (§ 7 Abs. 2a EStG: nur angeschaffte)", async () => {
    await reset();
    const { id } = await imBau();
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, kind: "kfz" }, SPAETER);
    await expect(buchhaltung.updateAsset(actor, id, { name: "Spezialanhänger", method: "elektro" })).rejects.toThrow(/§ 7 Abs\. 2a EStG/);
    expect((await zeileIm(id, 2027)).method).toBe("linear");
  });

  it("lehnt die Fertigstellung ab, wenn der IAB nicht mehr passt", async () => {
    await reset();
    const { id } = await imBau();
    const abzug = await iab.iabErfassen(actor, { jahr: 2023, betrag: 900_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 900_000, herabsetzung: 900_000, nutzungBestaetigt: true });
    // Abzug 2023: Die Investition muss bis 2026 fertig sein (§ 7g Abs. 3 Satz 1 EStG)
    await expect(buchhaltung.completeAsset(actor, id, FERTIG, SPAETER)).rejects.toThrow(/IAB-Zuordnung zurück/);
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-12-01" }, SPAETER);
    // Nach der späten Eingabe ist kein Rest mehr offen: weder in der Liste noch in der Anlage EÜR des Abzugsjahres
    expect((await iab.iabBestand()).find((r) => r.id === abzug.id)!.offen).toBe(0);
    expect((await iab.iabBestand(undefined, 2026)).find((r) => r.id === abzug.id)!.offen).toBe(0);
    expect((await iab.iabEuerWerte(2023)).offeneIabReste).toBe(0);
    expect((await iab.iabZuordnungen()).find((z) => z.assetId === id)!.entfaelltMitRest).toBe(false);
    expect((await iab.iabEuerWerte(2026)).figures).toMatchObject({ iabHinzurechnungVorDreiJahren: 900_000, iabHerabsetzung: 900_000 });
  });

  it("IAB: in der Frist fertig, erst nach dem Jahreswechsel eingetragen: Die Hinzurechnung bleibt möglich", async () => {
    await reset();
    const { id } = await imBau();
    const abzug = await iab.iabErfassen(actor, { jahr: 2023, betrag: 900_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 900_000, herabsetzung: 900_000, nutzungBestaetigt: true });
    // Fertig im Dezember 2026, also im dritten Jahr nach dem Abzug (§ 7g Abs. 2 und 3 EStG); wann der Tag eingetragen wird, ändert daran nichts
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-12-01" }, "2027-01-10");
    expect((await iab.iabEuerWerte(2026)).figures).toMatchObject({ iabHinzurechnungVorDreiJahren: 900_000 });
  });

  it("Fertigstellen und IAB-Zuordnung derselben Anlage gleichzeitig: keine Verklemmung der Sperren", async () => {
    await reset();
    const { id } = await imBau();
    const erfassen = (jahr: number) => iab.iabErfassen(actor, { jahr, betrag: 100_000, art: "altbestand" } as never);
    const [a, b] = [await erfassen(2024), await erfassen(2025)];
    const ganz = (iabId: string) => ({ iabId, hinzurechnung: 100_000, herabsetzung: 0, nutzungBestaetigt: true }) as const;
    await iab.iabZuordnen(actor, id, ganz(a.id));
    const ergebnisse = await Promise.allSettled([
      buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-11-01" }, "2026-12-15"),
      iab.iabZuordnen(actor, id, ganz(b.id)),
    ]);
    const fehler = ergebnisse.flatMap((e) => (e.status === "rejected" ? [String(e.reason?.cause?.message ?? e.reason?.message)] : []));
    expect(fehler).not.toContain("deadlock detected");
  });

  it("Rest zurücknehmen und späte Fertigstellung gleichzeitig: Der Betrag wird nicht zurückgenommen und auch noch hinzugerechnet", async () => {
    await reset();
    const beleg = await gebucht("2022-03-05", 1_000_000, ANHAENGER);
    const id = (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true });
    const wartende = async () =>
      (await sql<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)[0]!.n;
    const bis = async (fertig: () => Promise<boolean>) => {
      for (let i = 0; i < 200 && !(await fertig()); i++) await new Promise((weiter) => setTimeout(weiter, 25));
    };
    let laeufe: Promise<PromiseSettledResult<unknown>[]> | undefined;
    // Eine Sperre auf dem Abzug hält „Rest zurücknehmen“ zwischen dem Lesen des Bestands und dem Schreiben an
    await sql.begin(async (tx) => {
      await tx`select id from iab_abzuege where id = ${abzug.id} for update`;
      const rest = iab.iabRestZuruecknehmen(actor, abzug.id);
      await bis(async () => (await wartende()) === 1);
      let beendet = false;
      // In der Frist fertig, erst jetzt eingetragen (§ 7g Abs. 2 und 3 EStG)
      const fertigstellen = buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2023-11-01" }, SPAETER).finally(() => {
        beendet = true;
      });
      laeufe = Promise.allSettled([rest, fertigstellen]);
      await bis(async () => beendet || (await wartende()) === 2);
    });
    await laeufe;
    const [zeile] = await sql<{ summe: number }[]>`select (a.korrektur + coalesce((select sum(z.hinzurechnung) from iab_zuordnungen z
      where z.iab_id = a.id), 0))::int as summe from iab_abzuege a where a.id = ${abzug.id}`;
    expect(zeile!.summe).toBeLessThanOrEqual(400_000);
  });

  it("Fertigstellung: Die Hinzurechnung darf 50 % der Herstellungskosten nicht übersteigen", async () => {
    await reset();
    const { id } = await imBau();
    const abzug = await iab.iabErfassen(actor, { jahr: 2024, betrag: 1_000_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    // Herstellungskosten 18.000 €, höchstens 9.000 € (§ 7g Abs. 2 Satz 1 EStG); im Bau stehen die Kosten noch nicht fest
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 1_000_000, herabsetzung: 0, nutzungBestaetigt: true });
    await expect(buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-11-01" }, "2026-12-15")).rejects.toThrow(/IAB-Zuordnung zurück/);
  });

  it("Rest zurücknehmen nach der Frist hebt die Zuordnung zu einer Anlage auf, die noch im Bau ist", async () => {
    await reset();
    const { id } = await imBau();
    // Abzug 2020: Die Frist endete 2023 (§ 7g Abs. 3 EStG); die Anlage ist noch im Bau, hinzugerechnet wurde nichts
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 400_000, nutzungBestaetigt: true });
    // Die Rückfrage nennt die Zuordnung, die dabei wegfällt (DESIGN.md, Rückfragen: darunter stehen die Folgen)
    expect((await iab.iabZuordnungen()).find((z) => z.assetId === id)!.entfaelltMitRest).toBe(true);
    await expect(iab.iabRestZuruecknehmen(actor, abzug.id)).resolves.toBe(400_000);
    // Die Zuordnung bindet danach nichts mehr und steht der Fertigstellung nicht im Weg
    expect((await iab.iabZuordnungen()).filter((z) => z.assetId === id)).toEqual([]);
    await buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-12-01" }, SPAETER);
    expect((await zeileIm(id, 2026)).steuerlicheAnschaffungskosten).toBe(1_800_000);
  });

  it("Rest zurücknehmen vor dem Ende der Frist lässt die Zuordnung zu einer Anlage im Bau stehen, sie bindet ihren Betrag weiter", async () => {
    await reset();
    const { id } = await imBau();
    // Abzug aus dem laufenden Jahr: Die Frist endet erst in drei Jahren (§ 7g Abs. 3 EStG), die Anlage kann bis dahin fertig werden
    const jahr = Number(germanDay().slice(0, 4));
    const abzug = await iab.iabErfassen(actor, { jahr, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 300_000, herabsetzung: 300_000, nutzungBestaetigt: true });
    expect((await iab.iabBestand()).find((r) => r.id === abzug.id)!.offen).toBe(100_000);
    await expect(iab.iabRestZuruecknehmen(actor, abzug.id)).resolves.toBe(100_000);
    expect((await iab.iabZuordnungen()).filter((z) => z.assetId === id).map((z) => z.hinzurechnung)).toEqual([300_000]);
    expect((await iab.iabBestand()).find((r) => r.id === abzug.id)!.offen).toBe(0);
  });

  it("Rückfrage zum IAB-Rest: Vor dem Ende der Frist fällt die Zuordnung zu einer Anlage im Bau nicht weg", async () => {
    await reset();
    const { id } = await imBau();
    // Abzug im laufenden Jahr: Seine Frist läuft noch
    const jahr = Number(germanDay().slice(0, 4));
    const abzug = await iab.iabErfassen(actor, { jahr, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true });
    expect((await iab.iabZuordnungen()).find((z) => z.assetId === id)!.entfaelltMitRest).toBe(false);
  });

  it("Rückfrage zum IAB-Rest: Nach der Frist fällt nur die Zuordnung zu einer Anlage im Bau weg, nicht die zu fertigen Anlagen", async () => {
    await reset();
    // Kosten und Fertigstellung liegen innerhalb der Frist des Abzugs 2020 (bis 2023, § 7g Abs. 3 EStG)
    const anlage = async (name: string, asset: Partial<Angaben>) => {
      const beleg = await gebucht("2022-03-05", 1_000_000, { ...ANHAENGER, name, ...asset });
      return (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    };
    const gekauft = await anlage("Gekaufter Anhänger", { underConstruction: false });
    const fertig = await anlage("Fertiger Anhänger", {});
    const offenerBau = await anlage("Anhänger im Bau", {});
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 900_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    for (const id of [gekauft, fertig, offenerBau]) {
      await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 300_000, herabsetzung: 0, nutzungBestaetigt: true });
    }
    await buchhaltung.completeAsset(actor, fertig, { ...FERTIG, date: "2023-11-01" }, "2023-11-01");

    const faellt = async () => (await iab.iabZuordnungen()).map((z) => [z.name, z.entfaelltMitRest]).sort();
    expect(await faellt()).toEqual([
      ["Anhänger im Bau", true],
      ["Fertiger Anhänger", false],
      ["Gekaufter Anhänger", false],
    ]);
    // Was die Rückfrage nennt, fällt weg, alles andere bleibt
    await expect(iab.iabRestZuruecknehmen(actor, abzug.id)).resolves.toBe(300_000);
    expect(await faellt()).toEqual([
      ["Fertiger Anhänger", false],
      ["Gekaufter Anhänger", false],
    ]);
  });

  it("Ein IAB, dessen Betrag nach der Frist anderweitig zugeordnet wurde, wird nicht ein zweites Mal hinzugerechnet", async () => {
    await reset();
    const anlage = async (name: string, asset: Partial<Angaben>) => {
      const beleg = await gebucht("2022-03-05", 1_000_000, { ...ANHAENGER, name, ...asset });
      return (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    };
    const bau = await anlage("Anhänger im Bau", {});
    const gekauft = await anlage("Gekaufter Anhänger", { underConstruction: false });
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const ganz = { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true } as const;
    await iab.iabZuordnen(actor, bau, ganz);
    // Jede der beiden Stellen darf ablehnen; zusammen darf nicht mehr hinzugerechnet werden als abgezogen (§ 7g Abs. 2 Satz 1 EStG)
    await iab.iabZuordnen(actor, gekauft, ganz).catch(() => undefined);
    await buchhaltung.completeAsset(actor, bau, { ...FERTIG, date: "2023-11-01" }, SPAETER).catch(() => undefined);
    const [zeile] = await sql<{ summe: number }[]>`select coalesce(sum(z.hinzurechnung), 0)::int as summe from iab_zuordnungen z
      join assets a on a.id = z.asset_id where z.iab_id = ${abzug.id} and (a.construction_account is null or a.completion_entry_id is not null)`;
    expect(zeile!.summe).toBeLessThanOrEqual(400_000);
  });

  it("IAB nach der Frist: Der Betrag geht erst an eine andere Anlage, wenn die Zuordnung zur Anlage im Bau zurückgenommen ist", async () => {
    await reset();
    const anlage = async (name: string, asset: Partial<Angaben>) => {
      const beleg = await gebucht("2022-03-05", 1_000_000, { ...ANHAENGER, name, ...asset });
      return (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    };
    const bau = await anlage("Anhänger im Bau", {});
    const gekauft = await anlage("Gekaufter Anhänger", { underConstruction: false });
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const ganz = { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true } as const;
    await iab.iabZuordnen(actor, bau, ganz);
    // Die Liste zeigt den Betrag nach der Frist als offen (§ 7g Abs. 3 EStG), an eine andere Anlage geht er aber noch nicht
    expect((await iab.iabBestand()).find((r) => r.id === abzug.id)!.offen).toBe(400_000);
    await expect(iab.iabZuordnen(actor, gekauft, ganz)).rejects.toThrow(/noch der Anlage im Bau „Anhänger im Bau“ zugeordnet/);
    await iab.iabZuordnungZuruecknehmen(actor, bau, abzug.id);
    await iab.iabZuordnen(actor, gekauft, ganz);
  });

  it("IAB nach der Frist: Die Meldung nennt alle Anlagen im Bau, denen der Betrag noch zugeordnet ist", async () => {
    await reset();
    const anlage = async (name: string, asset: Partial<Angaben>) => {
      const beleg = await gebucht("2022-03-05", 1_000_000, { ...ANHAENGER, name, ...asset });
      return (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    };
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const teil = (hinzurechnung: number) => ({ iabId: abzug.id, hinzurechnung, herabsetzung: 0, nutzungBestaetigt: true }) as const;
    // Namen enthalten selbst Kommas; verbunden wird wie in der Rückfrage zum IAB-Rest
    for (const name of ["Anhänger 3,5 t", "Kofferanhänger", "Pritschenanhänger"]) await iab.iabZuordnen(actor, await anlage(name, {}), teil(100_000));
    const gekauft = await anlage("Gekaufter Anhänger", { underConstruction: false });
    await expect(iab.iabZuordnen(actor, gekauft, teil(400_000))).rejects.toThrow(
      "Der Betrag ist noch den Anlagen im Bau „Anhänger 3,5 t“; „Kofferanhänger“ und „Pritschenanhänger“ zugeordnet. Nimm diese Zuordnungen zuerst zurück.",
    );
  });

  it("IAB nach der Frist: Die Meldung nennt die Anlagen im Bau nach ihren Namen, unabhängig von der Reihenfolge der Zuordnung", async () => {
    await reset();
    const anlage = async (name: string, asset: Partial<Angaben>) => {
      const beleg = await gebucht("2022-03-05", 1_000_000, { ...ANHAENGER, name, ...asset });
      return (await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`)[0]!.id;
    };
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 300_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const teil = (hinzurechnung: number) => ({ iabId: abzug.id, hinzurechnung, herabsetzung: 0, nutzungBestaetigt: true }) as const;
    for (const name of ["Pritschenanhänger", "Kofferanhänger"]) await iab.iabZuordnen(actor, await anlage(name, {}), teil(100_000));
    const gekauft = await anlage("Gekaufter Anhänger", { underConstruction: false });
    await expect(iab.iabZuordnen(actor, gekauft, teil(300_000))).rejects.toThrow("den Anlagen im Bau „Kofferanhänger“ und „Pritschenanhänger“ zugeordnet");
  });

  it("Fertigstellung: Je IAB rechnen alle Zuordnungen zusammen nicht mehr hinzu als abgezogen", async () => {
    await reset();
    const { id } = await imBau();
    const abzug = await iab.iabErfassen(actor, { jahr: 2024, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true });
    // Eine zweite Zuordnung desselben Betrags, an iabZuordnen vorbei (etwa aus einer früheren Fassung): Die Fertigstellung lehnt ab
    const beleg = await gebucht("2026-04-01", 1_000_000, { ...ANHAENGER, name: "Gekaufter Anhänger", underConstruction: false });
    const [gekauft] = await sql<{ id: string }[]>`select id from assets where document_id = ${beleg}`;
    await sql`insert into iab_zuordnungen (iab_id, asset_id, hinzurechnung, herabsetzung, nutzung_bestaetigt) values (${abzug.id}, ${gekauft!.id}, 400000, 0, true)`;
    await expect(buchhaltung.completeAsset(actor, id, { ...FERTIG, date: "2026-11-01" }, "2026-12-15")).rejects.toThrow(/zusammen mehr hinzu als abgezogen/);
  });

  it("IAB-Formular: Die Zeile einer Anlage, die noch im Bau ist, bietet es für jedes Abzugsjahr an", async () => {
    await reset();
    const { passtZurZuordnung } = await import("../../../routes/_app/anlagen/-iab-zuordnen.tsx");
    const { id } = await imBau();
    const zeile = await zeileIm(id, 2026);
    // Investitionsjahr ist erst das Jahr der Fertigstellung; Frist und Grenze prüft dann completeAsset
    expect(passtZurZuordnung(zeile as never, 2022, false, 1)).toBe(true);
    expect(passtZurZuordnung(zeile as never, 2026, false, 1)).toBe(true);
    expect(zeile.completionDate).toBeNull();
  });
});
