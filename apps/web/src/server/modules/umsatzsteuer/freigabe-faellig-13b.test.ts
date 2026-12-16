import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * Umbuchungen der geparkten Steuer nach § 13b in ein späteres Jahr erst an ihrem Tag (#2201): wie bei der Vorsteuer aus
 * #693 (freigabe-faellig.test.ts) für die EU-Leistung mit Leistung nach dem Belegmonat (#2181) und mit Teilleistungen je
 * Monat (#2182). Die Steuer entsteht mit Ablauf des Monats der Leistung, bei Zahlung vorher insoweit mit Ablauf des Monats
 * der Zahlung (§ 13b Abs. 1 und Abs. 4 Satz 2 UStG). Erfundener Fall wie in steuerentstehung-13b-vorher.test.ts.
 */
describe.skipIf(!testDatabaseUrl)("Freigaben nach § 13b in ein späteres Jahr erst an ihrem Tag (#2201)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let umsatzsteuer: typeof import("./index.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let vorgang: typeof import("../auswertungen/abgleich-vorgang.ts");
  const actor = "freigabe-faellig-13b";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    umsatzsteuer = await import("./index.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    vorgang = await import("../auswertungen/abgleich-vorgang.ts");
  }, 60_000);

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await sql?.end();
  });

  /** Heute in Haben (today()): nur die Uhr der App, die Datenbank behält ihre */
  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T12:00:00Z`) });

  /** Der stündliche Lauf an diesem Tag; wie viele Freigaben er gebucht hat */
  const faellige = async (heute: string) => {
    amTag(heute);
    const { gebucht, fehler } = await umsatzsteuer.runDueFreigaben(heute);
    expect(fehler).toEqual([]);
    return gebucht;
  };

  const voll = { ...leer13b, kz46: 100_000, kz47: 19_000, kz67: 19_000 };
  const halb = { ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 9_500 };
  const drittel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
  /** Software-Abo Dezember 2026 bis Februar 2027, 300,00 € netto, Rechnung Anfang Dezember */
  const abo = { datum: "2026-12-05", von: "2026-12-01", bis: "2027-02-28", netto: 30_000, teilleistungen: true } as const;

  const buchungenAb = async (tag: string) => Number((await sql`select count(*)::int as n from journal_entries where date >= ${tag}`)[0]!.n);
  const monate = async (year: number, months: number[]) => {
    const ergebnis = [];
    for (const month of months) ergebnis.push(await f.monat(year, month));
    return ergebnis;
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

  // Das Beispiel aus #2181: Jahreslizenz für 2027, Rechnung vom 10.12.2026, im Januar noch nicht bezahlt
  it("Jahreslizenz 2027 im Dezember gebucht (SKR04, Ist): im Januar Kontenrahmen und Versteuerung frei, Kleinunternehmer gesperrt mit Beleg", async () => {
    await f.firma({ kontenrahmen: "SKR04", versteuerung: "ist" });
    amTag("2026-12-10");
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-12-31" });
    expect(await buchungenAb("2027-01-01")).toBe(0);
    const locks = await guard.settingsLocks("2027-01-05");
    expect({ kontenrahmen: locks.kontenrahmen, versteuerung: locks.versteuerung }).toEqual({ kontenrahmen: null, versteuerung: null });
    const [beleg] = await sql`select invoice_number from documents where id = ${id}`;
    expect(locks.kleinunternehmer).toContain(`Beispiel Cloud Ltd. · ${beleg!.invoice_number as string}`);

    expect(await faellige("2027-12-30")).toBe(0);
    expect(await faellige("2027-12-31")).toBe(1);
    expect(await faellige("2027-12-31")).toBe(0);
    expect([await f.monat(2026, 12), await f.monat(2027, 1), await f.monat(2027, 12)]).toEqual([leer13b, leer13b, voll]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2026, 12],
      [2027, 12],
    ]);
  });

  it("Lauf verspätet, im nächsten Jahr (SKR03, Soll): Freigabe zum 31.12.2027, nicht zum Tag des Laufs", async () => {
    await f.firma();
    amTag("2026-12-10");
    await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-12-31" });
    amTag("2028-01-04");
    expect(await faellige("2028-01-04")).toBe(1);
    expect([await f.monat(2027, 12), await f.monat(2028, 1)]).toEqual([voll, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Teilleistungen Dezember bis Februar (SKR03, Soll): Dezember sofort, Januar und Februar im Lauf", async () => {
    await f.firma();
    amTag("2026-12-05");
    await f.beleg(abo);
    expect(await buchungenAb("2027-01-01")).toBe(0);
    expect(await f.monat(2026, 12)).toEqual(drittel);
    // Solange die Freigaben warten, meldet kein Abgleich etwas
    await ohneAbweichung([
      [2026, 12],
      [2027, 1],
    ]);
    expect(await faellige("2027-01-31")).toBe(1);
    expect(await faellige("2027-02-27")).toBe(0);
    // Verspätet: Der Februar kommt mit seinem eigenen Tag
    expect(await faellige("2027-03-02")).toBe(1);
    expect([await f.monat(2026, 12), ...(await monate(2027, [1, 2, 3]))]).toEqual([drittel, drittel, drittel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2026, 12],
      [2027, 1],
      [2027, 2],
    ]);
  });

  it("Teilleistungen, Zahlung nach den Tagen, bevor der Lauf gebucht hat (SKR04, Soll): je Monat ein Drittel, März leer", async () => {
    await f.firma({ kontenrahmen: "SKR04" });
    amTag("2026-12-05");
    const id = await f.beleg(abo);
    amTag("2027-03-05");
    await f.zahlung(id, -30_000, "2027-03-01");
    expect(await faellige("2027-03-05")).toBe(0);
    expect([await f.monat(2026, 12), ...(await monate(2027, [1, 2, 3]))]).toEqual([drittel, drittel, drittel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Zahlung im neuen Jahr vor dem Tag (SKR03, Ist): die Hälfte im Februar, der Rest mit Ablauf des März", async () => {
    await f.firma({ versteuerung: "ist" });
    amTag("2026-12-10");
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-03-01", bis: "2027-03-31" });
    amTag("2027-02-10");
    await f.zahlung(id, -50_000, "2027-02-10");
    expect(await faellige("2027-03-31")).toBe(0);
    expect(await monate(2027, [1, 2, 3])).toEqual([leer13b, halb, halb]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Storno vor dem Tag: der Lauf bucht nichts", async () => {
    await f.firma();
    amTag("2026-12-10");
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    const cancellation = await import("../belege/cancellation.ts");
    await cancellation.cancelDocument(actor, id, { reason: "Doppelt erfasst" }, "2026-12-20");
    expect(await faellige("2027-02-10")).toBe(0);
    expect(await monate(2027, [1])).toEqual([leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Teilleistungen über zwei Jahreswechsel, das Jahr dazwischen abgeschlossen (SKR03, Soll): seine Teile kommen mit dem ersten offenen Tag", async () => {
    await f.firma();
    await sql`update company set journal_ab = 2025`;
    amTag("2025-12-05");
    // 14 Monate zu je 100,00 €: Dezember 2025 beim Buchen, 2026 und Januar 2027 warten auf den Lauf
    await f.beleg({ datum: "2025-12-05", von: "2025-12-01", bis: "2027-01-31", netto: 140_000, teilleistungen: true });
    await sql`insert into year_closings (year) values (2026)`;
    expect(await faellige("2027-02-05")).toBe(1);
    const teile = (n: number) => ({ ...leer13b, kz46: n * 10_000, kz47: n * 1_900, kz67: n * 1_900 });
    expect([await f.monat(2025, 12), await f.monat(2026, 6), await f.monat(2027, 1), await f.monat(2027, 2)]).toEqual([teile(1), leer13b, teile(13), leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });
});
