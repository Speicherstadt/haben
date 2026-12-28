import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, book, kombiAsset, m, noCosts, onePercent, privateUseTestbed, quarter, reset, today, vehicle } from "./test-private-use.ts";

/* Was Karte und Formular zum Privatanteil zeigen (#1092), alle Angaben erfunden */

describe.skipIf(!testDatabaseUrl)("Übersicht zum Privatanteil (Postgres)", () => {
  privateUseTestbed();

  const overview = async (id: string, day = today) => {
    const [row] = await m.db.db.select().from(m.db.schema.vehicles).where(eq(m.db.schema.vehicles.id, id));
    return m.log.privateUseOverview(row!, 2026, day);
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
      (await overview(id))!.postings.map(({ month, date, reversedOn, isSettlement, settledByYear }) => [month, date, reversedOn, isSettlement, settledByYear]);
    expect(await states()).toEqual([
      [45, "2026-12-31", null, true, false],
      [3, "2026-03-31", null, false, true],
    ]);
    await m.log.reversePrivateUse(actor, closing.id);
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
    const [march] = await m.sql`select id from trips where start_km = 8000`;
    await m.log.reverseTrip(actor, march!.id as string);
    const day = { startDate: "2026-03-20", endDate: "2026-03-20" };
    const split = { vehicleId: id, ...day, kind: "betrieblich" as const, destination: "Musterstadt", detour: "", purpose: "Workshop", partner: "Kunde A" };
    await m.log.createTrip(actor, { ...split, startKm: 8_000, endKm: 9_000 }, today);
    await m.log.createTrip(actor, { vehicleId: id, ...day, kind: "privat", startKm: 9_000, endKm: 10_000 }, today);
    expect(await changed()).toEqual([{ month: 3, kmChanged: true }]);
    await book(quarter(id, { month: 45, costs: { ...noCosts, runningWithVat: 900_000 } }));
    expect((await changed()).every(({ kmChanged }) => !kmChanged)).toBe(true);
  });

  it("nennt die 1-%-Regel als Hindernis und die Gesellschafter der GbR", async () => {
    await reset("ist", "SKR04", "gbr");
    await m.stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    const asset = await m.books.createAsset(actor, { ...kombiAsset, privateUse: onePercent });
    const { id } = await vehicle("Kombi", { assetId: asset.id });
    const result = await overview(id);
    expect(result).toMatchObject({ hasAsset: true, inputVat: null, gbrPartners: [{ number: 1, name: "Testperson A" }] });
    expect(result?.problem).toContain("1-%-Regel");
  });

  it("fragt Kleinunternehmer nicht nach Vorsteuer und zeigt in der GmbH nichts", async () => {
    await reset();
    const { id } = await vehicle();
    await m.sql`update company set kleinunternehmer = true`;
    expect((await overview(id))?.withVat).toBe(false);
    await m.sql`update company set rechtsform = 'gmbh', kleinunternehmer = false`;
    expect(await overview(id)).toBeNull();
  });
});
