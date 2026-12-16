import { ACCOUNTS } from "@haben/core";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * § 13b mit Teilleistungen je Monat (#2182), Randfälle: Reihenfolge und Tag der Zahlungen, abgeschlossene Jahre, keine
 * unnötigen Umkehrungen, Rundung. Erfundene Fälle wie in steuerentstehung-13b-teilleistungen.test.ts; je Test steht
 * darüber, welche Stelle er sichert.
 */
describe.skipIf(!testDatabaseUrl)("§ 13b mit Teilleistungen je Monat: Randfälle (#2182)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let bank: typeof import("../bank/index.ts");
  let umsatzsteuer: typeof import("./index.ts");
  const actor = "entstehung-13b-teilleistungen-randfaelle";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    bank = await import("../bank/index.ts");
    umsatzsteuer = await import("./index.ts");
  }, 60_000);

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Heute in Haben (today()): Freigaben in ein Jahr nach heute warten auf ihren Tag (#2201) */
  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T12:00:00Z`) });

  afterAll(async () => {
    await sql?.end();
  });

  const monate = async (paare: [number, number][]) => {
    const ergebnis = [];
    for (const [year, month] of paare) ergebnis.push(await f.monat(year, month));
    return ergebnis;
  };
  const kz = (base: number, tax: number) => ({ ...leer13b, kz46: base, kz47: tax, kz67: tax });
  const drittel = kz(10_000, 1_900);
  const vorab = { datum: "2026-04-20", von: "2026-05-01", bis: "2026-07-31", netto: 30_000, teilleistungen: true } as const;
  /** Freigaben, die umgekehrt wurden, und wie oft */
  const umkehrungen = async () =>
    (
      await sql`select r.reverses_id, count(*)::int as n from journal_entries r where r.source_type = 'freigabe' and r.reverses_id is not null group by r.reverses_id`
    ).map((r) => r.n as number);

  // vorsteuer-freigabe.ts, freigabeNachziehen: parkart vor leistungNichtAusgefuehrt
  it("Rechnung nach dem Zeitraum, im Februar schon ganz bezahlt: Januar ein Drittel, Februar der Rest, März nichts", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-04-05", von: "2026-01-01", bis: "2026-03-31", netto: 30_000, teilleistungen: true });
    await f.zahlung(id, -30_000, "2026-02-10");
    expect(
      await monate([
        [2026, 1],
        [2026, 2],
        [2026, 3],
      ]),
    ).toEqual([drittel, kz(20_000, 3_800), leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // steuer13b-anteil.ts, plan13b: frühestens am Tag der Belegbuchung
  it("Jahr der ersten Teilleistungen abgeschlossen, Rechnung im August: gebucht zum Belegdatum, alles im August", async () => {
    await f.firma();
    await sql`insert into year_closings (year) values (2026)`;
    // Gebucht, wenn die Rechnung da ist
    amTag("2027-08-05");
    const id = await f.beleg({ datum: "2027-08-05", von: "2026-11-01", bis: "2027-02-28", netto: 40_000, teilleistungen: true });
    expect(await f.buchungstag(id)).toBe("2027-08-05");
    expect(
      await monate([
        [2027, 1],
        [2027, 2],
        [2027, 8],
      ]),
    ).toEqual([leer13b, leer13b, kz(40_000, 7_600)]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // steuer13b-freigabe.ts, freigabe13bNachziehen: kein Tag in einem abgeschlossenen Jahr
  it("Jahr der letzten Teilleistungen abgeschlossen, die Hälfte im Dezember bezahlt: Zuordnung geht, nichts in 2027", async () => {
    await f.firma();
    await sql`insert into year_closings (year) values (2027)`;
    const id = await f.beleg({ datum: "2026-11-05", von: "2026-11-01", bis: "2027-02-28", netto: 40_000, teilleistungen: true });
    await f.zahlung(id, -20_000, "2026-12-20");
    const viertel = kz(10_000, 1_900);
    expect(
      await monate([
        [2026, 11],
        [2026, 12],
      ]),
    ).toEqual([viertel, viertel]);
    const [n] = await sql`select count(*)::int as n from journal_entries where date >= '2027-01-01'`;
    expect(n!.n).toBe(0);
  });

  // steuer13b-freigabe.ts, freigabe13bNachziehen: gleich13b(teil, dortSumme) lässt eine passende Freigabe stehen
  it("monatliche Zahlung im Mai: die Freigaben für Juni und Juli bleiben stehen, nichts wird umgekehrt", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -10_000, "2026-05-15");
    expect(await umkehrungen()).toEqual([]);
  });

  // steuer13b-freigabe.ts, spaetereFreigaben: ohne schon umgekehrte Freigaben
  it("Aufhebung der Vorauszahlung im Mai: keine Freigabe wird zweimal umgekehrt", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    const zuordnung = await f.zahlung(id, -30_000, "2026-04-25");
    await bank.reverseAllocation(actor, zuordnung, "2026-05-10");
    expect((await umkehrungen()).filter((n) => n > 1)).toEqual([]);
  });

  // steuer13b-anteil.ts, erledigt13b: bis einschließlich des Monatsletzten (addDays(bis, 1))
  it("Vorauszahlung ganz bezahlt am 30.04., dem Monatsletzten: alles im April", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -30_000, "2026-04-30");
    expect(
      await monate([
        [2026, 4],
        [2026, 5],
        [2026, 6],
        [2026, 7],
      ]),
    ).toEqual([kz(30_000, 5_700), leer13b, leer13b, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // steuer13b-anteil.ts, steuer13bAnteil: verglichen wird bis zum Monatsende (monatsendeVon), nicht bis zum Tag der Zahlung
  it("Zahlung im Monat der Teilleistung: die Zuordnung bucht selbst nichts um, keine Freigabe außer den drei zum Monatsende", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -10_000, "2026-05-15");
    const ust = [ACCOUNTS.SKR03.ustRc, ACCOUNTS.SKR04.ustRc];
    const [zuordnung] = await sql`select count(*)::int as n from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'allocation' and l.account in ${sql(ust)}`;
    expect(zuordnung!.n).toBe(0);
    const [freigaben] = await sql`select count(*)::int as n from journal_entries where source_type = 'freigabe' and source_id = ${id}`;
    expect(freigaben!.n).toBe(3);
  });

  // entstanden13b: je Wert der größere Betrag aus Zahlung und Plan, sonst fällt der Stand im Oktober um 2 Cent
  it("Abo Mai 2026 bis April 2027, 1.000,00 € netto, die Hälfte am 25.04. bezahlt: kein Monat mit negativen Kennzahlen", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-04-20", von: "2026-05-01", bis: "2027-04-30", netto: 100_000, teilleistungen: true });
    await f.zahlung(id, -50_000, "2026-04-25");
    // Die Teilleistungen von 2027 bucht der Lauf an ihrem Tag; danach ist nichts mehr geparkt
    amTag("2027-05-01");
    expect((await umsatzsteuer.runDueFreigaben("2027-05-01")).fehler).toEqual([]);
    const alle: [number, number][] = [
      [2026, 4],
      [2026, 5],
      [2026, 6],
      [2026, 7],
      [2026, 8],
      [2026, 9],
      [2026, 10],
    ];
    // Bis Oktober sind gezahlt und ausgeführt je 500,00 €: April alles, Mai bis Oktober nichts
    expect(await monate(alle)).toEqual([kz(50_000, 9_500), leer13b, leer13b, leer13b, leer13b, leer13b, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });
});
