import { eq } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { PrivateUsePostingInput } from "./private-use-schema.ts";

/*
 * Privatanteil nach dem Fahrtenbuch (#1092) mit Postgres. Der Kombi kostet 36.000 € netto und läuft sechs Jahre: 6.000 € AfA
 * im Jahr, für die Umsatzsteuer 7.200 € (ein Fünftel). Im ersten Quartal sind 2.000 von 10.000 km privat, im zweiten 2.000
 * von 4.000. Alle Angaben sind erfunden.
 */

describe.skipIf(!testDatabaseUrl)("Privatanteil laut Fahrtenbuch (Postgres)", () => {
  let log: typeof import("./index.ts");
  let books: typeof import("../buchhaltung/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let euer: typeof import("../auswertungen/euer-quelle.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let umsatz: typeof import("../auswertungen/gesamtumsatz.ts");
  let gbr: typeof import("../jahreserklaerung/gbr-zuordnung.ts");
  let documents: typeof import("../belege/documents.ts");
  let db: typeof import("../../db/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const today = "2027-01-15";

  beforeAll(async () => {
    sql = await setupTestDb();
    log = await import("./index.ts");
    books = await import("../buchhaltung/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    euer = await import("../auswertungen/euer-quelle.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    umsatz = await import("../auswertungen/gesamtumsatz.ts");
    gbr = await import("../jahreserklaerung/gbr-zuordnung.ts");
    documents = await import("../belege/documents.ts");
    db = await import("../../db/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function reset(versteuerung: "ist" | "soll" = "ist", kontenrahmen: "SKR03" | "SKR04" = "SKR04", rechtsform = "einzelunternehmen") {
    await leeren(
      sql,
    )`truncate trip_log_postings, trips, vehicles, leased_vehicle_years, leased_vehicles, asset_additions, asset_depreciations, assets, journal_lines,
      journal_entries, document_splits, documents, vat_returns, year_closings, kleinunternehmer_changes, gbr_shares, gbr_partners, company, seals, audit_log, audit_chain cascade`;
    await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland, rechtsform)
      values (1, 'Testfirma', ${versteuerung}, ${kontenrahmen}, 'BY', ${rechtsform})`;
  }

  const kombiAsset = {
    name: "Kombi",
    kind: "kfz" as const,
    method: "linear" as const,
    acquisitionDate: "2026-01-10",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    openingDate: "2026-01-10",
    openingBookValue: 3_600_000,
    disposalDate: null,
    note: "",
    privateUse: null,
  };
  const onePercent = { listPrice: 4_500_000, drive: "verbrenner" as const, rate: 100 as const, vat: true };
  const lease = {
    name: "Leasingwagen",
    listPrice: 4_500_000,
    drive: "verbrenner" as const,
    rate: 100 as const,
    vat: true,
    leaseStart: "2026-07-01",
    openingDate: null,
    leaseEnd: null,
    note: "",
  };

  type Links = { assetId?: string | null; leasedVehicleId?: string | null };
  /** Fahrzeug mit zwei Quartalen im Fahrtenbuch */
  async function vehicle(name = "Kombi", { assetId = null, leasedVehicleId = null }: Links = {}) {
    const values = { name, licensePlate: "XX-HB 123", assignment: "betrieblich" as const, assetId, leasedVehicleId };
    const { id } = await log.createVehicle(actor, values);
    const trip = (kind: "betrieblich" | "privat", startKm: number, endKm: number, day: string) =>
      log.createTrip(
        actor,
        {
          vehicleId: id,
          startDate: day,
          endDate: day,
          startKm,
          endKm,
          ...(kind === "privat" ? { kind } : { kind, destination: "Musterstadt", detour: "", purpose: "Workshop", partner: "Kunde A" }),
        },
        today,
      );
    await trip("betrieblich", 0, 8_000, "2026-02-10");
    await trip("privat", 8_000, 10_000, "2026-03-20");
    await trip("betrieblich", 10_000, 12_000, "2026-04-10");
    await trip("privat", 12_000, 14_000, "2026-06-20");
    return { id, values };
  }

  const noCosts = { runningWithVat: 0, runningWithoutVat: 0, leasingWithVat: 0, leasingWithoutVat: 0 };
  /** Erstes Quartal mit 4.000 € Kosten mit und 1.000 € ohne Vorsteuer */
  const quarter = (vehicleId: string, more: Partial<PrivateUsePostingInput> = {}): PrivateUsePostingInput => ({
    vehicleId,
    year: 2026,
    month: 41,
    costs: { ...noCosts, runningWithVat: 400_000, runningWithoutVat: 100_000 },
    costShare: 10_000,
    inputVat: true,
    note: "Summen aus der Kontenliste",
    ...more,
  });
  const book = (input: PrivateUsePostingInput) => log.bookPrivateUse(actor, input, today);

  const balances = async () =>
    Object.fromEntries(
      (
        await sql`select l.account, sum(l.debit - l.credit)::bigint as saldo from journal_lines l
          join journal_entries e on e.id = l.entry_id where e.source_type = 'fahrtenbuch' group by l.account having sum(l.debit - l.credit) <> 0`
      ).map((r) => [r.account as string, Number(r.saldo)]),
    );
  const amount = (rows: { key: string; amount: number }[], key: string) => rows.find((r) => r.key === key)?.amount ?? 0;
  const kz81 = async (month: number) => {
    const { kz81, tax81 } = await figures.computeVatFigures({ year: 2026, month });
    return { kz81, tax81 };
  };

  // Entnahme (4.000 € + 1.000 € + 1.500 € AfA) × 20 % = 1.300 €; Umsatzsteuer auf (4.000 € + 1.800 €) × 20 % = 1.160 €
  for (const [versteuerung, kontenrahmen, accounts] of [
    ["ist", "SKR04", { "2100": 152_040, "3806": -22_040, "4645": -116_000, "4639": -14_000 }],
    ["soll", "SKR03", { "1800": 152_040, "1776": -22_040, "8921": -116_000, "8924": -14_000 }],
  ] as const) {
    it(`${kontenrahmen}, ${versteuerung}: bucht ein Quartal in Journal, Kz 81, EÜR und Gesamtumsatz, ohne Abweichung im Abgleich`, async () => {
      await reset(versteuerung, kontenrahmen);
      const asset = await books.createAsset(actor, kombiAsset);
      const { id } = await vehicle("Kombi", { assetId: asset.id });

      const preview = await log.previewPrivateUse(quarter(id), today);
      expect(preview).toMatchObject({
        date: "2026-03-31",
        km: { business: 8_000, total: 10_000 },
        depreciation: 150_000,
        acquisition: 180_000,
        posting: { withdrawal: 130_000, vatBase: 116_000, vat: 22_040 },
        reported: false,
      });
      expect(await kz81(3)).toEqual({ kz81: 0, tax81: 0 });

      await book(quarter(id));
      expect(await balances()).toEqual(accounts);
      expect(await kz81(3)).toEqual({ kz81: 116_000, tax81: 22_040 });
      expect(await kz81(41)).toEqual({ kz81: 116_000, tax81: 22_040 });
      expect(await kz81(2)).toEqual({ kz81: 0, tax81: 0 });

      const report = await euer.euerAusDemJournal(2026, db.db);
      expect(amount(report.einnahmen, "privateKfz")).toBe(130_000);
      expect(amount(report.einnahmen, "ustEntnahmen")).toBe(22_040);
      expect(await umsatz.gesamtumsatzForYear(2026)).toMatchObject({ included: 116_000, items: [{ net: 116_000 }] });

      await books.bookDepreciation(actor, 2026, "2026-12-31");
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
      expect(abgleich.abweichungen((await abgleich.vatAbgleich({ year: 2026, month: 3 })).zeilen)).toEqual([]);
      expect(await sql`select tabelle, befund from haben_integrity_problems()`).toEqual([]);
    }, 60_000);
  }

  describe("Zeiträume je Fahrzeug", () => {
    it("bucht jeden Zeitraum einmal, nach seinem Ende und nur mit Kilometern", async () => {
      await reset();
      const { id } = await vehicle();
      await book(quarter(id));
      await expect(book(quarter(id))).rejects.toThrow("1. Quartal 2026 ist für dieses Fahrzeug schon gebucht");
      await expect(book(quarter(id, { month: 3 }))).rejects.toThrow("1. Quartal 2026 ist für dieses Fahrzeug schon gebucht");
      await expect(book(quarter(id, { month: 43 }))).rejects.toThrow("keine Kilometer");
      await expect(log.bookPrivateUse(actor, quarter(id, { month: 42 }), "2026-06-29")).rejects.toThrow("ab dem 30.06.2026");
      expect(await sql`select count(*)::int as n from trip_log_postings`).toEqual([{ n: 1 }]);
    });

    it("gleichzeitig zweimal gebucht entsteht nur eine Buchung", async () => {
      await reset();
      const { id } = await vehicle();
      const results = await Promise.allSettled([book(quarter(id)), book(quarter(id))]);
      expect(results.map((r) => r.status).toSorted()).toEqual(["fulfilled", "rejected"]);
      expect(await sql`select count(*)::int as n from journal_entries where source_type = 'fahrtenbuch'`).toEqual([{ n: 1 }]);
    });

    it("storniert mit Gegenbuchung und lässt den Zeitraum danach neu buchen", async () => {
      await reset();
      const { id } = await vehicle();
      const first = await book(quarter(id));
      await log.reversePrivateUse(actor, first.id);
      expect(await balances()).toEqual({});
      expect(await kz81(3)).toEqual({ kz81: 0, tax81: 0 });
      await expect(log.reversePrivateUse(actor, first.id)).rejects.toThrow("bereits storniert");
      await book(quarter(id, { costs: { ...noCosts, runningWithVat: 100_000 } }));
      expect(await kz81(3)).toEqual({ kz81: 20_000, tax81: 3_800 });
      const list = await log.listPrivateUse(id, 2026);
      expect(list.map((p) => ({ month: p.month, vatBase: p.vatBase, reversed: p.reversedOn !== null }))).toEqual([
        { month: 41, vatBase: 20_000, reversed: false },
        { month: 41, vatBase: 80_000, reversed: true },
      ]);
      expect(await sql`select tabelle, befund from haben_integrity_problems()`).toEqual([]);
    });

    it("in der GbR je Fahrzeug und Gesellschafter, auch im selben Zeitraum", async () => {
      await reset("ist", "SKR04", "gbr");
      await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
      await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
      const kombi = await vehicle("Kombi");
      const van = await vehicle("Transporter");
      await expect(book(quarter(kombi.id))).rejects.toThrow("Gesellschafter");

      const a = await book(quarter(kombi.id, { gbrPartnerNumber: 1 }));
      await book(quarter(van.id, { gbrPartnerNumber: 2, costs: { ...noCosts, runningWithVat: 200_000 } }));
      await expect(book(quarter(van.id, { gbrPartnerNumber: 1 }))).rejects.toThrow("schon gebucht");

      expect(await sql`select gbr_partner_number as partner, source_id from journal_entries order by gbr_partner_number`).toEqual([
        { partner: 1, source_id: kombi.id },
        { partner: 2, source_id: van.id },
      ]);
      expect((await log.listPrivateUse(van.id, 2026)).map((p) => p.partner)).toEqual(["Testperson B"]);
      expect(await gbr.gbrOhneZuordnung(2026)).toEqual([]);
      expect(await kz81(3)).toEqual({ kz81: 120_000, tax81: 22_800 });

      // Der Jahresausgleich gilt nur für das eine Fahrzeug; der Storno behält den Gesellschafter
      const year = await log.previewPrivateUse(quarter(van.id, { month: 45, costs: { ...noCosts, runningWithVat: 200_000 } }), today);
      expect(year.booked).toEqual({ withdrawal: 40_000, vatBase: 40_000, vat: 7_600 });
      await log.reversePrivateUse(actor, a.id);
      expect(await sql`select gbr_partner_number as partner from journal_entries where reverses_id is not null`).toEqual([{ partner: 1 }]);
      expect(await kz81(3)).toEqual({ kz81: 40_000, tax81: 7_600 });
    });
  });

  describe("Jahresausgleich", () => {
    it("bucht im Dezember nur den Unterschied zu den gebuchten Zeiträumen", async () => {
      await reset();
      const { id } = await vehicle();
      const costs = { ...noCosts, runningWithVat: 300_000 };
      await book(quarter(id, { costs }));
      await book(quarter(id, { month: 42, costs }));
      // Gebucht 20 % und 50 % von je 3.000 € = 2.100 €; im Jahr 4.000 von 14.000 km privat, von 6.000 € also 1.714,29 €
      const yearInput = quarter(id, { month: 45, costs: { ...noCosts, runningWithVat: 600_000 } });
      const { use, booked, posting } = await log.previewPrivateUse(yearInput, today);
      expect({ use, booked, posting }).toEqual({
        use: { withdrawal: 171_429, vatBase: 171_429, vat: 32_572 },
        booked: { withdrawal: 210_000, vatBase: 210_000, vat: 39_900 },
        posting: { withdrawal: -38_571, vatBase: -38_571, vat: -7_328 },
      });

      const closing = await book(yearInput);
      expect(await kz81(12)).toEqual({ kz81: -38_571, tax81: -7_328 });
      const report = await euer.euerAusDemJournal(2026, db.db);
      expect(amount(report.einnahmen, "privateKfz")).toBe(171_429);
      expect(amount(report.einnahmen, "ustEntnahmen")).toBe(32_572);
      expect(abgleich.abweichungen((await abgleich.vatAbgleich({ year: 2026, month: 12 })).zeilen)).toEqual([]);

      await expect(book(quarter(id, { month: 41 }))).rejects.toThrow("Das Jahr 2026 ist für dieses Fahrzeug schon gebucht");
      const [second] = await log.listPrivateUse(id, 2026).then((rows) => rows.filter((r) => r.month === 42));
      await expect(log.reversePrivateUse(actor, second!.id)).rejects.toThrow("Storniere zuerst das Jahr 2026");
      await log.reversePrivateUse(actor, closing.id);
      await log.reversePrivateUse(actor, second!.id);
      expect(await kz81(45)).toEqual({ kz81: 60_000, tax81: 11_400 });
    });

    it("bucht das Jahr ohne Zeiträume ganz und lehnt ab, wenn nichts mehr offen ist", async () => {
      await reset();
      const { id } = await vehicle();
      const yearInput = quarter(id, { month: 45, costs: { ...noCosts, runningWithoutVat: 700_000 } });
      expect((await log.previewPrivateUse(yearInput, today)).booked).toBeNull();
      await book(yearInput);
      expect(await balances()).toEqual({ "2100": 200_000, "4639": -200_000 });

      const van = await vehicle("Transporter");
      await expect(book(quarter(van.id, { costs: noCosts }))).rejects.toThrow("keinen Privatanteil");
    });
  });

  describe("Eine Methode je Fahrzeug und Jahr", () => {
    it("bucht nicht neben der 1-%-Regel einer Anlage und lässt sie danach nicht mehr zu", async () => {
      await reset();
      const asset = await books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
      const { id } = await vehicle("Kombi", { assetId: asset.id });
      await expect(book(quarter(id))).rejects.toThrow("1-%-Regel");

      await books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: null });
      const posting = await book(quarter(id));
      await expect(books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: onePercent })).rejects.toThrow("Storniere ihn im Fahrtenbuch");
      await expect(books.deleteAsset(actor, asset.id)).rejects.toThrow("Storniere ihn im Fahrtenbuch");
      await log.reversePrivateUse(actor, posting.id);
      await books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: onePercent });
    });

    it("bucht nicht neben der 1-%-Regel eines Leasingfahrzeugs, vor dessen Beginn schon", async () => {
      await reset();
      const leased = await books.createLeasedVehicle(actor, { ...lease, leaseStart: "2027-01-01" });
      const { id } = await vehicle("Leasingwagen", { leasedVehicleId: leased.id });
      await book(quarter(id));
      await expect(books.updateLeasedVehicle(actor, leased.id, lease)).rejects.toThrow("Storniere ihn im Fahrtenbuch");

      const other = await books.createLeasedVehicle(actor, lease);
      const second = await vehicle("Zweitwagen", { leasedVehicleId: other.id });
      await expect(book(quarter(second.id))).rejects.toThrow("1-%-Regel");
    });

    it("lässt nach dem Buchen eine Verknüpfung nur noch ergänzen, und nur ohne 1-%-Regel", async () => {
      await reset();
      const { id, values } = await vehicle();
      await book(quarter(id));
      const withRule = await books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
      const without = await books.createAsset(actor, kombiAsset);
      await expect(log.updateVehicle(actor, id, { ...values, assetId: withRule.id })).rejects.toThrow("1-%-Regel");
      await log.updateVehicle(actor, id, { ...values, assetId: without.id });
      await expect(log.updateVehicle(actor, id, values)).rejects.toThrow("Storniere ihn, bevor du");
    });

    it("zählt AfA und Anschaffungskosten einer Anlage nur bei einem Fahrzeug", async () => {
      await reset();
      const asset = await books.createAsset(actor, kombiAsset);
      const first = await vehicle("Kombi", { assetId: asset.id });
      const second = await vehicle("Zweiter Eintrag", { assetId: asset.id });
      await book(quarter(first.id));
      await expect(book(quarter(second.id))).rejects.toThrow("Mit derselben Anlage ist auch „Kombi“ verknüpft");
    });
  });

  it("rechnet nachträgliche Kosten der Anlage in AfA und Umsatzsteuer mit, auch bei einem Kauf ohne Vorsteuer", async () => {
    await reset();
    const asset = await books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    const document = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 92, 38]), filename: "einbau.jpg" });
    await documents.updateDocument(actor, document.id, {
      ...{ supplierName: "Werkstatt GmbH", supplierUstId: "", invoiceNumber: "N-1", documentDate: "2026-02-10", dueDate: null, payment: "bank", note: "" },
      asset: { name: "Kombi", kind: "kfz", method: "linear", usefulLifeMonths: 72, assetId: asset.id },
      amounts: [],
      positions: [{ category: "anlage", taxRate: 1900, net: 600_000, description: "Einbau", assetNumber: null }],
    });
    await documents.bookDocument(actor, document.id);

    // AfA (36.000 € + 6.000 €) ÷ 72 × 3 = 1.750 €; Umsatzsteuer: Februar und März je 6.000 € ÷ 60 = 200 €, mit Kauf 1.800 € dazu
    expect(await log.previewPrivateUse(quarter(id), today)).toMatchObject({ depreciation: 175_000, acquisition: 200_000 });
    expect(await log.previewPrivateUse(quarter(id, { inputVat: false }), today)).toMatchObject({ depreciation: 175_000, acquisition: 20_000 });
  });

  describe("Voraussetzungen", () => {
    it("rechnet als Kleinunternehmer ohne Umsatzsteuer und nur mit Bruttokosten", async () => {
      await reset();
      await sql`update company set kleinunternehmer = true`;
      const asset = await books.createAsset(actor, kombiAsset);
      const { id } = await vehicle("Kombi", { assetId: asset.id });
      await expect(book(quarter(id))).rejects.toThrow("Als Kleinunternehmer ziehst du keine Vorsteuer");
      await book(quarter(id, { costs: { ...noCosts, runningWithoutVat: 500_000 } }));
      expect(await balances()).toEqual({ "2100": 130_000, "4639": -130_000 });
      expect(await kz81(3)).toEqual({ kz81: 0, tax81: 0 });
    });

    it("lehnt GmbH, privates Fahrzeug und eine Hälfte der Kosten vor 2019 ab", async () => {
      await reset();
      const asset = await books.createAsset(actor, { ...kombiAsset, acquisitionDate: "2018-05-01", openingDate: "2026-01-01", openingBookValue: 1_000_000 });
      const { id } = await vehicle("Kombi", { assetId: asset.id });
      await expect(book(quarter(id, { costShare: 5_000 }))).rejects.toThrow("2019 bis 2030");
      const { id: privat } = await log.createVehicle(actor, {
        name: "Privatwagen",
        licensePlate: "XX-HB 124",
        assignment: "privat",
        assetId: null,
        leasedVehicleId: null,
      });
      await expect(book(quarter(privat))).rejects.toThrow("nur beim betrieblichen Fahrzeug");
      await sql`update company set rechtsform = 'gmbh'`;
      await expect(book(quarter(id))).rejects.toThrow("Arbeitslohn");
    });

    it("verlangt eine Notiz zur Herkunft der Kosten", async () => {
      await reset();
      const { id } = await vehicle();
      await expect(book(quarter(id, { note: " " }))).rejects.toThrow("woher die Kosten stammen");
    });

    it("schützt gebuchte Zeilen vor Änderung und Löschen", async () => {
      await reset();
      const { id } = await vehicle();
      await book(quarter(id));
      await expect(sql`update trip_log_postings set note = 'anders'`).rejects.toThrow();
      await expect(sql`delete from trip_log_postings`).rejects.toThrow();
    });
  });

  describe("Übersicht für Karte und Formular", () => {
    const overview = async (id: string, day = today) => {
      const [row] = await db.db.select().from(db.schema.vehicles).where(eq(db.schema.vehicles.id, id));
      return log.privateUseOverview(row!, 2026, day);
    };

    it("bietet Zeiträume mit privaten Kilometern an, nach ihrem Ende und bis sie gebucht sind", async () => {
      await reset();
      const { id } = await vehicle();
      expect(await overview(id)).toMatchObject({ periods: [3, 6, 45], postings: [], withVat: true, hasAsset: false, gbrPartners: null });
      expect((await overview(id, "2026-06-29"))?.periods).toEqual([3]);

      await book(quarter(id, { month: 3 }));
      expect((await overview(id))?.periods).toEqual([6, 45]);
      const closing = await book(quarter(id, { month: 45, costs: { ...noCosts, runningWithVat: 900_000 } }));
      expect((await overview(id))?.periods).toEqual([]);
      const states = async () =>
        (await overview(id))!.postings.map(({ month, date, reversedOn, isSettlement, settledByYear }) => [
          month,
          date,
          reversedOn,
          isSettlement,
          settledByYear,
        ]);
      expect(await states()).toEqual([
        [45, "2026-12-31", null, true, false],
        [3, "2026-03-31", null, false, true],
      ]);
      await log.reversePrivateUse(actor, closing.id);
      expect(await states()).toEqual([
        [45, "2026-12-31", expect.stringMatching(/^\d{4}-\d\d-\d\d$/), false, false],
        [3, "2026-03-31", null, false, false],
      ]);
      expect((await overview(id))?.periods).toEqual([6, 45]);
    });

    it("meldet Fahrten, die sich seit der Buchung geändert haben, am Zeitraum und nach dem Ausgleich nur am Jahr", async () => {
      await reset();
      const { id } = await vehicle();
      await book(quarter(id, { month: 3 }));
      const changed = async () => (await overview(id))!.postings.map(({ month, kmChanged }) => ({ month, kmChanged }));
      expect(await changed()).toEqual([{ month: 3, kmChanged: false }]);
      const [march] = await sql`select id from trips where start_km = 8000`;
      await log.reverseTrip(actor, march!.id as string);
      const day = { startDate: "2026-03-20", endDate: "2026-03-20" };
      const split = { vehicleId: id, ...day, kind: "betrieblich" as const, destination: "Musterstadt", detour: "", purpose: "Workshop", partner: "Kunde A" };
      await log.createTrip(actor, { ...split, startKm: 8_000, endKm: 9_000 }, today);
      await log.createTrip(actor, { vehicleId: id, ...day, kind: "privat", startKm: 9_000, endKm: 10_000 }, today);
      expect(await changed()).toEqual([{ month: 3, kmChanged: true }]);
      await book(quarter(id, { month: 45, costs: { ...noCosts, runningWithVat: 900_000 } }));
      expect((await changed()).every(({ kmChanged }) => !kmChanged)).toBe(true);
    });

    it("nennt die 1-%-Regel als Hindernis und die Gesellschafter der GbR", async () => {
      await reset("ist", "SKR04", "gbr");
      await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
      const asset = await books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
      const { id } = await vehicle("Kombi", { assetId: asset.id });
      const result = await overview(id);
      expect(result).toMatchObject({ hasAsset: true, inputVat: null, gbrPartners: [{ number: 1, name: "Testperson A" }] });
      expect(result?.problem).toContain("1-%-Regel");
    });

    it("fragt Kleinunternehmer nicht nach Vorsteuer und zeigt in der GmbH nichts", async () => {
      await reset();
      const { id } = await vehicle();
      await sql`update company set kleinunternehmer = true`;
      expect((await overview(id))?.withVat).toBe(false);
      await sql`update company set rechtsform = 'gmbh', kleinunternehmer = false`;
      expect(await overview(id)).toBeNull();
    });
  });
});
