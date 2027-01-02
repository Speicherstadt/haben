import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, book, kombiAsset, lease, m, onePercent, privateUseTestbed, quarter, reset, today, vehicle } from "./test-private-use.ts";

/* Privatanteil und verknüpfte Anlage oder Leasingfahrzeug (#1092): 1-%-Regel, AfA, Kostenstellen; alle Angaben erfunden */

describe.skipIf(!testDatabaseUrl)("Privatanteil mit Anlage oder Leasingfahrzeug (Postgres)", () => {
  privateUseTestbed();

  let documents: typeof import("../belege/documents.ts");
  beforeAll(async () => {
    documents = await import("../belege/documents.ts");
  });

  /** Gebuchter Beleg über den Kauf einer Anlage, die erste Rechnung einer Anlage im Bau (`imBau`) oder nachträgliche Kosten an `assetId` */
  async function purchase(
    net: number,
    documentDate: string,
    { assetId, taxRate = 1900, imBau = false }: { assetId?: string; taxRate?: number; imBau?: boolean } = {},
  ) {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 92, assetId ? 38 : 39, taxRate / 100]);
    const document = await documents.uploadDocument(actor, { bytes, filename: "rechnung.jpg" });
    await documents.updateDocument(actor, document.id, {
      ...{ supplierName: "Autohaus GmbH", supplierUstId: "", invoiceNumber: "K-1", documentDate, dueDate: null, payment: "bank", note: "" },
      asset: { name: "Kombi", kind: "kfz", method: "linear", usefulLifeMonths: 72, ...(assetId ? { assetId } : imBau ? { underConstruction: true } : {}) },
      amounts: [],
      positions: [{ category: "anlage", taxRate, net, description: "Kombi", assetNumber: null }],
    });
    await documents.bookDocument(actor, document.id);
    return document.id;
  }

  /** Meldungen nach der Fertigstellung am 15.05.2026 (#3466) */
  const fahrtenDavor =
    "„Kombi“ ist am 15.05.2026 fertiggestellt, Fahrten vor diesem Tag sperren den Zeitraum. Sind sie falsch erfasst, storniere sie und trag sie richtig ein; sonst kläre den Privatanteil für diesen Zeitraum mit deiner Steuerberatung außerhalb von Haben.";
  const zeitraumDavor = "„Kombi“ ist erst am 15.05.2026 fertiggestellt; für einen Zeitraum davor gibt es keinen Privatanteil mit der Anlage.";

  /** Anlage im Bau ab Januar 2026, am `date` (sonst 15.05.2026) fertiggestellt, und ein Fahrzeug dazu ohne Einträge */
  async function fertigOhneFahrten(date = "2026-05-15") {
    const documentId = await purchase(1_000_000, "2026-01-05", { imBau: true });
    const [imBau] = await m.sql`select id from assets where document_id = ${documentId}`;
    const values = { name: "Kombi", licensePlate: "XX-HB 123", assignment: "betrieblich" as const, assetId: imBau!.id as string, leasedVehicleId: null };
    const { id } = await m.log.createVehicle(actor, values);
    await m.books.completeAsset(actor, imBau!.id as string, { date, kind: "kfz", method: "linear", usefulLifeMonths: 72 }, today);
    return id;
  }

  describe("Eine Methode je Fahrzeug und Jahr", () => {
    it("bucht nicht neben der 1-%-Regel einer Anlage und lässt sie danach nicht mehr zu", async () => {
      await reset();
      const asset = await m.books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
      const { id } = await vehicle("Kombi", { assetId: asset.id });
      await expect(book(quarter(id))).rejects.toThrow("1-%-Regel");

      await m.books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: null });
      const posting = await book(quarter(id));
      await expect(m.books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: onePercent })).rejects.toThrow("Storniere ihn im Fahrtenbuch");
      await expect(m.books.deleteAsset(actor, asset.id)).rejects.toThrow("Storniere ihn im Fahrtenbuch");
      await m.log.reversePrivateUse(actor, posting.id);
      await m.books.updateAsset(actor, asset.id, { ...kombiAsset, privateUse: onePercent });
    });

    it("bucht nicht neben der 1-%-Regel eines Leasingfahrzeugs, vor dessen Beginn schon", async () => {
      await reset();
      const leased = await m.books.createLeasedVehicle(actor, { ...lease, leaseStart: "2027-01-01" });
      const { id } = await vehicle("Leasingwagen", { leasedVehicleId: leased.id });
      await book(quarter(id));
      await expect(m.books.updateLeasedVehicle(actor, leased.id, lease)).rejects.toThrow("Storniere ihn im Fahrtenbuch");
      await expect(m.books.deleteLeasedVehicle(actor, leased.id)).rejects.toThrow("Storniere ihn im Fahrtenbuch");

      const other = await m.books.createLeasedVehicle(actor, lease);
      const second = await vehicle("Zweitwagen", { leasedVehicleId: other.id });
      await expect(book(quarter(second.id))).rejects.toThrow("1-%-Regel");
    });

    it("lässt nach dem Buchen eine Verknüpfung nur noch ergänzen, und nur ohne 1-%-Regel", async () => {
      await reset();
      const { id, values } = await vehicle();
      await book(quarter(id));
      const withRule = await m.books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
      const without = await m.books.createAsset(actor, kombiAsset);
      await expect(m.log.updateVehicle(actor, id, { ...values, assetId: withRule.id })).rejects.toThrow("1-%-Regel");
      await m.log.updateVehicle(actor, id, { ...values, assetId: without.id });
      await expect(m.log.updateVehicle(actor, id, values)).rejects.toThrow("Storniere ihn, bevor du");
    });

    it("zählt AfA und Anschaffungskosten einer Anlage nur bei einem Fahrzeug", async () => {
      await reset();
      const asset = await m.books.createAsset(actor, kombiAsset);
      const first = await vehicle("Kombi", { assetId: asset.id });
      const second = await vehicle("Zweiter Eintrag", { assetId: asset.id });
      await book(quarter(first.id));
      await expect(book(quarter(second.id))).rejects.toThrow("Mit derselben Anlage ist auch „Kombi“ verknüpft");
      // Im nächsten Jahr kann es das andere sein: 1.500 € AfA im Quartal
      const april = "2027-04-15";
      const day = { startDate: "2027-02-10", endDate: "2027-02-10" };
      await m.log.createTrip(actor, { vehicleId: second.id, ...day, kind: "privat", startKm: 14_000, endKm: 15_000 }, april);
      expect(await m.log.previewPrivateUse(quarter(second.id, { year: 2027 }), april)).toMatchObject({ depreciation: 150_000 });
    });
  });

  it("rechnet nachträgliche Kosten der Anlage in AfA und Umsatzsteuer mit, auch bei einem Kauf ohne Vorsteuer", async () => {
    await reset();
    const asset = await m.books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    await purchase(600_000, "2026-02-10", { assetId: asset.id });

    // AfA (36.000 € + 6.000 €) ÷ 72 × 3 = 1.750 €; Umsatzsteuer: Februar und März je 6.000 € ÷ 60 = 200 €, mit Kauf 1.800 € dazu
    expect(await m.log.previewPrivateUse(quarter(id), today)).toMatchObject({ depreciation: 175_000, acquisition: 200_000 });
    expect(await m.log.previewPrivateUse(quarter(id, { inputVat: false }), today)).toMatchObject({ depreciation: 175_000, acquisition: 20_000 });
  });

  it("rechnet und bucht keinen Privatanteil mit einer Anlage im Bau, auch nicht nach der Fertigstellung für das Jahr davor (#3466)", async () => {
    await reset();
    const documentId = await purchase(1_000_000, "2026-01-05", { imBau: true });
    const [imBau] = await m.sql`select id from assets where document_id = ${documentId}`;
    const { id } = await vehicle("Kombi", { assetId: imBau!.id as string });
    const meldung = "„Kombi“ ist 2026 noch im Bau. Einen Privatanteil mit der Anlage gibt es erst ab dem Jahr der Fertigstellung.";
    await expect(m.log.previewPrivateUse(quarter(id), today)).rejects.toThrow(meldung);
    await expect(book(quarter(id))).rejects.toThrow(meldung);
    expect(await m.sql`select id from trip_log_postings`).toEqual([]);

    await m.books.completeAsset(actor, imBau!.id as string, { date: "2027-01-10", kind: "kfz", method: "linear", usefulLifeMonths: 72 }, today);
    await expect(book(quarter(id))).rejects.toThrow(meldung);
    const april = "2027-04-15";
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2027-02-10", endDate: "2027-02-10", kind: "privat", startKm: 14_000, endKm: 15_000 }, april);
    // 10.000 € ÷ 72 × 3 Monate ab Januar 2027
    expect(await m.log.previewPrivateUse(quarter(id, { year: 2027 }), april)).toMatchObject({ depreciation: 41_667 });
  });

  it("lehnt nach der Fertigstellung einen Zeitraum mit Fahrten vor ihrem Tag ab, auch das Jahr (#3466)", async () => {
    await reset();
    const documentId = await purchase(1_000_000, "2026-01-05", { imBau: true });
    const [imBau] = await m.sql`select id from assets where document_id = ${documentId}`;
    // Fahrten im Februar, März, April und Juni 2026
    const { id } = await vehicle("Kombi", { assetId: imBau!.id as string });
    await m.books.completeAsset(actor, imBau!.id as string, { date: "2026-05-15", kind: "kfz", method: "linear", usefulLifeMonths: 72 }, today);
    const meldung = fahrtenDavor;
    await expect(m.log.previewPrivateUse(quarter(id, { month: 42 }), today)).rejects.toThrow(meldung);
    await expect(m.log.previewPrivateUse(quarter(id, { month: 45 }), today)).rejects.toThrow(meldung);
    await expect(book(quarter(id, { month: 42 }))).rejects.toThrow(meldung);
    await expect(book(quarter(id, { month: 4 }))).rejects.toThrow(zeitraumDavor);
    await expect(book(quarter(id, { month: 45 }))).rejects.toThrow(meldung);
    expect(await m.sql`select id from trip_log_postings`).toEqual([]);

    // Ohne die Fahrt im April bleibt im zweiten Quartal nur die im Juni: 10.000 € ÷ 72 × 2 Monate ab Mai
    const [april] = await m.sql`select id from trips where vehicle_id = ${id} and start_km = 10000`;
    await m.log.reverseTrip(actor, april!.id as string);
    expect(await m.log.previewPrivateUse(quarter(id, { month: 42 }), today)).toMatchObject({ depreciation: 27_778 });
  });

  it("zählt einen Kilometerstand vor der Fertigstellung nicht als Fahrt und nimmt eine Fahrt an ihrem Tag an (#3466)", async () => {
    await reset();
    const id = await fertigOhneFahrten();
    await m.log.createTrip(actor, { vehicleId: id, kind: "stand", date: "2026-04-01", km: 10 }, today);
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2026-05-15", endDate: "2026-05-15", kind: "privat", startKm: 10, endKm: 100 }, today);
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2026-06-10", endDate: "2026-06-10", kind: "privat", startKm: 100, endKm: 200 }, today);

    await expect(m.log.previewPrivateUse(quarter(id, { month: 42 }), today)).resolves.toMatchObject({ km: { total: 190 } });
    await expect(m.log.previewPrivateUse(quarter(id, { month: 45 }), today)).resolves.toMatchObject({ km: { total: 190 } });
    await book(quarter(id, { month: 5 }));
    await book(quarter(id, { month: 45 }));
    expect(await m.sql`select month from trip_log_postings order by month`).toEqual([{ month: 5 }, { month: 45 }]);
  });

  it("lehnt eine Fahrt am Tag vor der Fertigstellung ab (#3466)", async () => {
    await reset();
    const id = await fertigOhneFahrten();
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2026-05-14", endDate: "2026-05-14", kind: "privat", startKm: 10, endKm: 100 }, today);
    await expect(m.log.previewPrivateUse(quarter(id, { month: 42 }), today)).rejects.toThrow(fahrtenDavor);
  });

  it("nennt für einen Zeitraum ganz vor der Fertigstellung diesen Grund zuerst, auch wenn Fahrten darin stehen (#3466)", async () => {
    await reset();
    const id = await fertigOhneFahrten();
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2026-02-10", endDate: "2026-02-10", kind: "privat", startKm: 10, endKm: 100 }, today);
    // Stornieren öffnet das erste Quartal nicht, der Rat dazu wäre hier falsch
    await expect(m.log.previewPrivateUse(quarter(id), today)).rejects.toThrow(zeitraumDavor);
    await expect(book(quarter(id, { month: 2 }))).rejects.toThrow(zeitraumDavor);
  });

  it("nimmt einen Zeitraum an, der am Tag der Fertigstellung endet (#3466)", async () => {
    await reset();
    const id = await fertigOhneFahrten("2026-05-31");
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2026-05-31", endDate: "2026-05-31", kind: "privat", startKm: 10, endKm: 100 }, today);
    await expect(m.log.previewPrivateUse(quarter(id, { month: 5 }), today)).resolves.toMatchObject({ km: { total: 90 } });
  });

  it("lehnt einen Zeitraum vor der Fertigstellung mit nur Kilometerständen ab, ohne von Fahrten zu sprechen (#3466)", async () => {
    await reset();
    const id = await fertigOhneFahrten();
    await m.log.createTrip(actor, { vehicleId: id, kind: "stand", date: "2026-01-15", km: 10 }, today);
    await m.log.createTrip(actor, { vehicleId: id, kind: "stand", date: "2026-03-20", km: 500 }, today);
    await expect(m.log.previewPrivateUse(quarter(id), today)).rejects.toThrow(zeitraumDavor);
    await expect(book(quarter(id, { month: 3 }))).rejects.toThrow(zeitraumDavor);
  });

  it("verteilt alle Herstellungskosten ab der Fertigstellung auf fünf Jahre, nicht je Rechnung ab ihrem Tag (#3466)", async () => {
    await reset();
    const documentId = await purchase(1_000_000, "2026-01-05", { imBau: true });
    const [imBau] = await m.sql`select id from assets where document_id = ${documentId}`;
    await purchase(500_000, "2026-03-10", { assetId: imBau!.id as string });
    const { id } = await vehicle("Kombi", { assetId: imBau!.id as string });
    await m.books.completeAsset(actor, imBau!.id as string, { date: "2027-06-10", kind: "kfz", method: "linear", usefulLifeMonths: 72 }, "2027-06-10");

    const q4 = "2032-01-15";
    await m.log.createTrip(actor, { vehicleId: id, startDate: "2031-11-10", endDate: "2031-11-10", kind: "privat", startKm: 14_000, endKm: 15_000 }, q4);
    // Berichtigungszeitraum Juni 2027 bis Mai 2032 (§ 10 Abs. 4 Satz 1 Nr. 2, § 15a Abs. 1 UStG): 15.000 € ÷ 60 × 3 Monate
    expect(await m.log.previewPrivateUse(quarter(id, { year: 2031, month: 44 }), q4)).toMatchObject({ acquisition: 75_000 });
  });

  it("wartet auf eine laufende Änderung der Anlage und lehnt danach neben der 1-%-Regel ab", async () => {
    await reset();
    const asset = await m.books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    const bookings: Promise<string>[] = [];
    await m.sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`update assets set private_use = ${JSON.stringify(onePercent)}::text::jsonb where id = ${asset.id}`;
      const booking = book(quarter(id)).then(
        () => "gebucht",
        (error: Error) => error.message,
      );
      bookings.push(booking);
      await Promise.race([booking, new Promise((done) => setTimeout(done, 500))]);
    });
    expect((await Promise.all(bookings))[0]).toContain("1-%-Regel");
  });

  it("trägt an Erlösen und Umsatzsteuer die Kostenstellen der Anlage, auch eine archivierte", async () => {
    await reset();
    const kost1Id = await m.costCenters.createCostCenter(actor, { dimension: "kost1", code: "WERK", name: "Werkstatt" });
    const kost2Id = await m.costCenters.createCostCenter(actor, { dimension: "kost2", code: "KFZ7", name: "Kombi" });
    const asset = await m.books.createAsset(actor, { ...kombiAsset, kost1Id, kost2Id });
    await m.costCenters.setCostCenterArchived(actor, kost1Id, true);
    await book(quarter((await vehicle("Kombi", { assetId: asset.id })).id));
    const centers = { kost1: "WERK", kost2: "KFZ7" };
    expect(
      await m.sql`select l.account, l.kost1, l.kost2 from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'fahrtenbuch' order by l.account`,
    ).toEqual([
      { account: "2100", kost1: null, kost2: null },
      { account: "3806", ...centers },
      { account: "4639", ...centers },
      { account: "4645", ...centers },
    ]);
  });

  it("zählt die Anschaffungskosten beim Wechsel zur Regelbesteuerung erst ab deren Monat", async () => {
    await reset();
    await m.sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set kleinunternehmer = false`;
      await tx`insert into kleinunternehmer_changes (id, effective_date, kleinunternehmer, explicit_date, source)
        values (1, '2020-01-01', true, false, 'setting'), (2, '2026-03-01', false, true, 'setting')`;
    });
    const asset = await m.books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    // 600 € im Monat, nur März: (4.000 € + 600 €) × 20 %
    expect(await m.log.previewPrivateUse(quarter(id), today)).toMatchObject({ acquisition: 60_000, posting: { vatBase: 92_000, vat: 17_480 } });
  });

  it("lehnt ab, wenn sich die AfA nicht rechnen lässt oder ein Bruchteil bei einer Anschaffung ab 2031 gelten soll", async () => {
    await reset();
    const asset = await m.books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    await m.sql`update assets set useful_life_months = null where id = ${asset.id}`;
    await expect(book(quarter(id))).rejects.toThrow("lässt sich nicht rechnen: Nutzungsdauer fehlt");

    const later = await m.books.createAsset(actor, { ...kombiAsset, acquisitionDate: "2031-01-10", openingDate: "2031-01-10" });
    const van = await vehicle("Van", { assetId: later.id });
    const april = "2031-04-15";
    await m.log.createTrip(actor, { vehicleId: van.id, startDate: "2031-02-10", endDate: "2031-02-10", kind: "privat", startKm: 14_000, endKm: 15_000 }, april);
    await expect(m.log.previewPrivateUse(quarter(van.id, { year: 2031, costShare: 5_000 }), april)).rejects.toThrow("2019 bis 2030");
  });

  it("belegt die Vorsteuer beim Kauf nach dem Beleg der Anlage oder der letzten Buchung vor", async () => {
    await reset();
    const inputVat = async (id: string) => {
      const [row] = await m.db.db.select().from(m.db.schema.vehicles).where(eq(m.db.schema.vehicles.id, id));
      return (await m.log.privateUseOverview(row!, 2026, today))?.inputVat;
    };
    for (const [name, taxRate, expected] of [
      ["Van", 1900, true],
      ["Privatkauf", 0, false],
    ] as const) {
      const documentId = await purchase(3_600_000, "2026-01-10", { taxRate });
      const [bought] = await m.sql`select id from assets where document_id = ${documentId}`;
      expect(await inputVat((await vehicle(name, { assetId: bought!.id as string })).id)).toBe(expected);
    }

    const asset = await m.books.createAsset(actor, kombiAsset);
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    expect(await inputVat(id)).toBeNull();
    await book(quarter(id));
    expect(await inputVat(id)).toBe(true);
    // Mit nachträglichen Kosten sagt der gebuchte Betrag nichts mehr über den Kauf
    await purchase(600_000, "2026-04-10", { assetId: asset.id });
    expect(await inputVat(id)).toBeNull();
  });
});
