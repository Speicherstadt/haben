import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/* Freigaben nach § 13b, die auf ihr Jahr warten (#2201): Ereignisse am Beleg, Teilleistungen, Kontenrahmenwechsel */
describe.skipIf(!testDatabaseUrl)("Wartende Freigaben nach § 13b: Ereignisse (#2201)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let umsatzsteuer: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let vorgang: typeof import("../auswertungen/abgleich-vorgang.ts");
  const actor = "freigabe-faellig-13b-ereignisse";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    umsatzsteuer = await import("./index.ts");
    bank = await import("../bank/index.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    vorgang = await import("../auswertungen/abgleich-vorgang.ts");
  }, 60_000);

  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await sql?.end();
  });

  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T12:00:00Z`) });
  const faellige = async (heute: string) => {
    amTag(heute);
    const { gebucht, fehler } = await umsatzsteuer.runDueFreigaben(heute);
    expect(fehler).toEqual([]);
    return gebucht;
  };
  const monate = async (year: number, months: number[]) => {
    const r = [];
    for (const m of months) r.push(await f.monat(year, m));
    return r;
  };
  async function ohneAbweichung(monate: [number, number][]) {
    for (const [year, month] of monate) {
      expect(
        (await abgleich.vatAbgleich({ year, month })).zeilen.filter((z) => z.journal !== z.quelle),
        `${year}-${month}`,
      ).toEqual([]);
    }
    for (const year of new Set(monate.map(([y]) => y))) {
      expect(
        (await abgleich.euerAbgleich(year)).zeilen.filter((z) => z.journal !== z.quelle),
        `EÜR ${year}`,
      ).toEqual([]);
      expect(await vorgang.vorgangZeilen(year), `Vorgänge ${year}`).toEqual([]);
    }
  }

  const drittel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
  const sechstel = { ...leer13b, kz46: 5_000, kz47: 950, kz67: 950 };
  const halb = { ...leer13b, kz46: 15_000, kz47: 2_850, kz67: 2_850 };
  const abo = { datum: "2026-12-05", von: "2026-12-01", bis: "2027-02-28", netto: 30_000, teilleistungen: true } as const;

  it("Teilleistungen über den Jahreswechsel, Kontenrahmen im Januar gewechselt: Lauf bucht im neuen Rahmen ohne Abweichung", async () => {
    await f.firma();
    // Die Datenbank prüft die Jahressperre mit ihrer eigenen Uhr (2026): deshalb ein Jahr früher
    await sql`update company set journal_ab = 2025`;
    amTag("2025-12-05");
    await f.beleg({ datum: "2025-12-05", von: "2025-12-01", bis: "2026-02-28", netto: 30_000, teilleistungen: true });
    amTag("2026-01-05");
    expect((await guard.settingsLocks("2026-01-05")).kontenrahmen).toBeNull();
    await sql`update company set kontenrahmen = 'SKR04'`;
    expect(await faellige("2026-01-31")).toBe(1);
    expect(await faellige("2026-02-28")).toBe(1);
    expect([await f.monat(2025, 12), ...(await monate(2026, [1, 2]))]).toEqual([drittel, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2025, 12],
      [2026, 1],
      [2026, 2],
    ]);
  });

  it("Teilleistungen, Zahlung der Hälfte im Dezember, erst im Januar zugeordnet: Dezember die Hälfte, Januar ein Sechstel, Februar ein Drittel", async () => {
    await f.firma();
    amTag("2026-12-05");
    const id = await f.beleg(abo);
    amTag("2027-01-10");
    await f.zahlung(id, -15_000, "2026-12-20");
    await faellige("2027-01-31");
    await faellige("2027-02-28");
    expect([await f.monat(2026, 12), ...(await monate(2027, [1, 2, 3]))]).toEqual([halb, sechstel, drittel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Leistung im Januar, Hälfte im Dezember bezahlt, Aufhebung im Februar vor dem Lauf: Dezember halb, Januar halb, Februar null", async () => {
    await f.firma();
    amTag("2026-12-10");
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    const zuordnung = await f.zahlung(id, -50_000, "2026-12-15");
    // Die Zahlung im Dezember bucht nichts ins neue Jahr: Die Freigabe der anderen Hälfte wartet auf den Lauf
    expect(Number((await sql`select count(*)::int as n from journal_entries where date >= '2027-01-01'`)[0]!.n)).toBe(0);
    amTag("2027-02-10");
    await bank.reverseAllocation(actor, zuordnung, "2027-02-10");
    expect(await faellige("2027-02-10")).toBe(0);
    const h = { ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 9_500 };
    expect([await f.monat(2026, 12), ...(await monate(2027, [1, 2]))]).toEqual([h, h, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Ohne Vorsteuerabzug (Anteil 0 %): Kleinunternehmer nicht gesperrt", async () => {
    await f.firma();
    amTag("2026-12-10");
    await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-12-31", vorsteuerAnteil: 0 });
    expect((await guard.settingsLocks("2027-01-05")).kleinunternehmer).toBeNull();
  });
});
