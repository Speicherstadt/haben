import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { dkbCsv } from "./test-kontoauszug.ts";

/* KOST1 und KOST2 früherer Direktbuchungen im Vorschlag (#4522), ohne Sphären; mit Sphären steht es in bank-sphaeren.test.ts */
describe.skipIf(!testDatabaseUrl)("Gelernte Kostenstellen im Bankabgleich (Postgres, #4522)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let bestaetigen: typeof import("./bestaetigen.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  const actor = "gelernte-kostenstellen";
  let laden: string;
  let werkstatt: string;
  let umbau: string;
  let messe: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    bestaetigen = await import("./bestaetigen.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: string, versteuerung: string) {
    await leeren(
      sql,
    )`truncate bank_booking_rules, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung})`;
    await bank.importStatement(
      actor,
      dkbCsv([
        ["13.10.26", "Funknetz AG", "Oktober", "-20,00"],
        ["13.11.26", "Funknetz AG", "November", "-20,00"],
        ["13.12.26", "Funknetz AG", "Dezember", "-20,00"],
        ["14.12.26", "Funknetz AG", "Zusatzkarte", "-20,00"],
      ]),
      null,
    );
    const stelle = (dimension: "kost1" | "kost2", code: string, name: string) =>
      kostenstellen.createCostCenter(actor, { dimension, code, name, sphaere: null });
    laden = await stelle("kost1", "100", "Laden");
    werkstatt = await stelle("kost1", "200", "Werkstatt");
    umbau = await stelle("kost2", "P1", "Umbau");
    messe = await stelle("kost2", "P2", "Messe");
  }
  beforeEach(() => firma("SKR03", "ist"));

  const idVon = async (zweck: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id;
  const telefon = async (zweck: string, kosten: { kost1Id?: string | null; kost2Id?: string | null }) =>
    bank.allocate(
      actor,
      bank.allocationSchema.parse({
        kind: "kategorie",
        transactionId: await idVon(zweck),
        amount: -20_00,
        kategorie: { kategorie: "telefon", steuersatz: 0 },
        ...kosten,
      }),
    );
  async function vorgabe(standard: { defaultKost1Id?: string; defaultKost2Id?: string }) {
    const [konto] = await sql<{ id: string; name: string }[]>`select id, name from bank_accounts`;
    await bank.updateAccount(actor, { ...konto!, ...standard } as never);
  }
  async function zeileZu(zweck: string) {
    const zeilen = await bank.umsatzauswahl(await bank.listAccounts(), "offen", "", { feld: "datum", richtung: "ab" } as never);
    return zeilen.find((zeile) => zeile.purpose === zweck)!;
  }
  /** Die Kostenstellen, die die Zeile zum Bestätigen zeigt */
  async function kostenText(zweck: string) {
    const { kosten = null } = (await zeileZu(zweck)).bestaetigung as { kosten?: string };
    return kosten;
  }
  const journal = async (zweck: string) =>
    sql<{ kost1: string | null; kost2: string | null }[]>`select l.kost1, l.kost2 from journal_lines l join journal_entries e on e.id = l.entry_id
      join allocations a on a.id = e.source_id join bank_transactions t on t.id = a.transaction_id
     where t.purpose = ${zweck} and (l.kost1 is not null or l.kost2 is not null)`;

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ])("%s, %s: zeigt KOST1 und KOST2 der früheren Buchungen und bucht sie beim Bestätigen", async (kontenrahmen, versteuerung) => {
    await firma(kontenrahmen, versteuerung);
    await vorgabe({ defaultKost1Id: werkstatt, defaultKost2Id: messe });
    for (const zweck of ["Oktober", "November"]) await telefon(zweck, { kost1Id: laden, kost2Id: umbau });
    expect(await kostenText("Dezember")).toBe("KOST1 100 · KOST2 P1");
    expect((await bank.transactionDetail(await idVon("Dezember")))!.direct).toMatchObject({ kind: "kategorie", kosten: { kost1: [laden], kost2: [umbau] } });
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Dezember")]);
    expect(await journal("Dezember")).toEqual([{ kost1: "100", kost2: "P1" }]);
  });

  it("nimmt je Kostenstelle die Vorgabe des Kontos, wenn sie wechselte", async () => {
    await telefon("Oktober", { kost1Id: laden, kost2Id: umbau });
    await telefon("November", { kost1Id: laden, kost2Id: messe });
    expect(await kostenText("Dezember")).toBe("KOST1 100 Laden");
    await vorgabe({ defaultKost1Id: werkstatt, defaultKost2Id: messe });
    expect(await kostenText("Dezember")).toBe("KOST1 100 · KOST2 P2");
  });

  async function zweitesKonto() {
    const auszug = dkbCsv(
      [
        ["15.12.26", "Funknetz AG", "Shop eins", "-20,00"],
        ["16.12.26", "Funknetz AG", "Shop zwei", "-20,00"],
      ],
      "DE02 1203 0000 0000 2020 51",
    );
    await bank.importStatement(actor, auszug, null);
    const [konto] = await sql<{ id: string; name: string }[]>`select a.id, a.name from bank_accounts a
      join bank_transactions t on t.bank_account_id = a.id where t.purpose = 'Shop eins'`;
    return konto!;
  }

  it("lernt je Bankkonto: Auf einem zweiten Konto gilt dessen Vorgabe, bis dort anders gebucht wurde", async () => {
    await vorgabe({ defaultKost1Id: laden });
    for (const zweck of ["Oktober", "November"]) await telefon(zweck, { kost1Id: laden, kost2Id: umbau });
    const shop = await zweitesKonto();
    // Die Buchungsart ist über beide Konten gelernt, die Kostenstelle nicht
    expect(await kostenText("Shop eins")).toBe(null);
    await bank.updateAccount(actor, { ...shop, defaultKost1Id: werkstatt } as never);
    expect(await kostenText("Shop eins")).toBe("KOST1 200 Werkstatt");
    expect(await kostenText("Dezember")).toBe("KOST1 100 · KOST2 P1");
    await telefon("Shop eins", { kost1Id: werkstatt, kost2Id: messe });
    expect(await kostenText("Shop zwei")).toBe("KOST1 200 · KOST2 P2");
    expect(await kostenText("Dezember")).toBe("KOST1 100 · KOST2 P1");
  });

  it("zählt die Buchungsart über beide Konten zusammen", async () => {
    await zweitesKonto();
    for (const zweck of ["Oktober", "Shop eins"]) await telefon(zweck, {});
    for (const zweck of ["Dezember", "Shop zwei"])
      expect((await bank.transactionDetail(await idVon(zweck)))!.direct).toMatchObject({
        kind: "kategorie",
        reasons: ["2 von 2 Umsätzen von dieser Gegenpartei so gebucht, zuletzt am 15.12.2026"],
      });
  });

  it("bleibt nach Buchungen ohne Kostenstelle bei der Vorgabe des Kontos", async () => {
    for (const zweck of ["Oktober", "November"]) await telefon(zweck, { kost1Id: null, kost2Id: null });
    expect(await kostenText("Dezember")).toBe(null);
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Dezember")]);
    expect(await journal("Dezember")).toEqual([]);
    await vorgabe({ defaultKost1Id: werkstatt });
    expect(await kostenText("Zusatzkarte")).toBe("KOST1 200 Werkstatt");
  });

  it("übergeht Buchungen ohne Kostenstelle aus der Zeit, bevor es sie gab, danach sind sie nicht eindeutig", async () => {
    await telefon("Oktober", { kost1Id: null, kost2Id: null });
    const garten = await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "300", name: "Garten", sphaere: null });
    await telefon("November", { kost1Id: garten, kost2Id: umbau });
    // P1 gab es schon im Oktober
    expect(await kostenText("Dezember")).toBe("KOST1 300 Garten");
    await telefon("Dezember", { kost1Id: null, kost2Id: umbau });
    expect(await kostenText("Zusatzkarte")).toBe(null);
  });

  it("schlägt eine archivierte Kostenstelle nicht vor, sondern die seitdem gewählte oder die Vorgabe des Kontos", async () => {
    await vorgabe({ defaultKost2Id: messe });
    await telefon("Oktober", { kost1Id: laden, kost2Id: umbau });
    await telefon("November", { kost1Id: werkstatt, kost2Id: umbau });
    for (const id of [laden, umbau]) await kostenstellen.setCostCenterArchived(actor, id, true);
    expect(await kostenText("Dezember")).toBe("KOST1 200 · KOST2 P2");
    // Auch eine archivierte Vorgabe entfällt, in der Zeile und in der Buchung
    await kostenstellen.setCostCenterArchived(actor, messe, true);
    expect(await kostenText("Dezember")).toBe("KOST1 200 Werkstatt");
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Dezember")]);
    expect(await journal("Dezember")).toEqual([{ kost1: "200", kost2: null }]);
  });

  describe("mit einer Buchungsregel für denselben Umsatz (#4497)", () => {
    const regel = (kategorie: string) =>
      bank.speichereBuchungsregel(actor, {
        aktiv: true,
        alleBedingungen: true,
        alleKonten: true,
        kontoIds: [],
        bedingungen: [{ feld: "gegenpartei", operator: "ist", text: "Funknetz AG" }],
        kategorie,
        steuersatz: 0,
      } as never);

    it.each(["telefon", "software"])("nimmt zur Kategorie der Regel (%s) die Vorgabe des Kontos, nicht das Gelernte", async (kategorie) => {
      for (const zweck of ["Oktober", "November"]) await telefon(zweck, { kost1Id: laden, kost2Id: umbau });
      await vorgabe({ defaultKost1Id: werkstatt, defaultKost2Id: messe });
      await regel(kategorie);
      const dezember = await idVon("Dezember");
      expect(await zeileZu("Dezember")).toMatchObject({
        regel: { beschreibung: expect.stringContaining("Funknetz AG") },
        bestaetigung: { kosten: "KOST1 200 · KOST2 P2", input: { kategorie: { kategorie }, kost1Id: werkstatt, kost2Id: messe } },
      });
      // Ohne Gelerntes wählt auch das Formular die Vorgabe des Kontos vor
      const { direct } = (await bank.transactionDetail(dezember))!;
      expect(direct).toMatchObject({ regel: {}, kategorie: { kategorie } });
      expect(direct).not.toHaveProperty("kosten");
      await bestaetigen.bestaetigeVorschlaege(actor, [dezember]);
      expect(await journal("Dezember")).toEqual([{ kost1: "200", kost2: "P2" }]);
    });

    it("bucht ohne Vorgabe des Kontos keine Kostenstelle; ohne die Regel gilt wieder das Gelernte", async () => {
      for (const zweck of ["Oktober", "November"]) await telefon(zweck, { kost1Id: laden, kost2Id: umbau });
      const id = await regel("software");
      expect(await kostenText("Dezember")).toBe(null);
      await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Dezember")]);
      expect(await journal("Dezember")).toEqual([]);
      await bank.setzeBuchungsregelAktiv(actor, id, false);
      expect(await kostenText("Zusatzkarte")).toBe("KOST1 100 · KOST2 P1");
    });
  });

  it("zählt eine aufgehobene Buchung nicht", async () => {
    await telefon("Oktober", { kost1Id: laden });
    await telefon("November", { kost1Id: werkstatt });
    const [zuordnung] = await sql<{ id: string }[]>`select id from allocations where transaction_id = ${await idVon("November")}`;
    await bank.reverseAllocation(actor, zuordnung!.id);
    await telefon("November", { kost1Id: laden });
    expect(await kostenText("Dezember")).toBe("KOST1 100 Laden");
  });
});
