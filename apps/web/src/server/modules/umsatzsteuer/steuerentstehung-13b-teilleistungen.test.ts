import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * § 13b Abs. 1 UStG mit Teilleistungen je Monat (#2182): Mit dem Häkchen am Beleg entsteht die Steuer je Teilleistung mit
 * Ablauf des Monats, in dem sie endet (§ 13b Abs. 4 Satz 1 mit § 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG, UStAE 13.4),
 * bei Zahlung vorher insoweit im Monat der Zahlung (§ 13b Abs. 4 Satz 2 UStG). Haben verteilt gleichmäßig. Erfundener
 * Fall: Software-Abo eines Anbieters aus dem EU-Ausland über drei Monate, 300,00 € netto, 57,00 € Steuer, je Monat
 * 100,00 € und 19,00 €.
 */
describe.skipIf(!testDatabaseUrl)("§ 13b mit Teilleistungen je Monat (#2182)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let vorgang: typeof import("../auswertungen/abgleich-vorgang.ts");
  const actor = "entstehung-13b-teilleistungen";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    abgleich = await import("../auswertungen/abgleich.ts");
    vorgang = await import("../auswertungen/abgleich-vorgang.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const drittel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
  const voll = { ...leer13b, kz46: 30_000, kz47: 5_700, kz67: 5_700 };
  /** Januar bis März 2026 */
  const abo = { von: "2026-01-01", bis: "2026-03-31", netto: 30_000, teilleistungen: true } as const;
  /** Mai bis Juli 2026, Rechnung vorher im April */
  const vorab = { datum: "2026-04-20", von: "2026-05-01", bis: "2026-07-31", netto: 30_000, teilleistungen: true } as const;

  const monate = async (year: number, months: number[]) => {
    const ergebnis = [];
    for (const month of months) ergebnis.push(await f.monat(year, month));
    return ergebnis;
  };

  /** Journal, Erläuterung, EÜR und Vorgänge ohne Abweichung in den Monaten */
  async function ohneAbweichung(monate: [number, number][]) {
    for (const [year, month] of monate) {
      const v = await abgleich.vatAbgleich({ year, month });
      expect(
        v.zeilen.filter((z) => z.journal !== z.quelle),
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

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`${kontenrahmen}, ${versteuerung}: Rechnung nach dem Zeitraum, je Monat ein Drittel, gebucht zum Ende des ersten Monats`, async () => {
        await f.firma({ kontenrahmen, versteuerung });
        const id = await f.beleg({ datum: "2026-04-05", ...abo });
        expect(await f.buchungstag(id)).toBe("2026-01-31");
        expect(await monate(2026, [1, 2, 3, 4])).toEqual([drittel, drittel, drittel, leer13b]);
        expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
        expect(await f.erlaeuterung(2026, 2)).toEqual([{ date: "2026-02-28", base: 10_000, tax: 1_900, deductible: 1_900 }]);
        const alle: [number, number][] = [
          [2026, 1],
          [2026, 2],
          [2026, 3],
          [2026, 4],
        ];
        await ohneAbweichung(alle);
        // Die Zahlung nach dem Zeitraum ändert nichts mehr
        await f.zahlung(id, -30_000, "2026-04-20");
        expect(await monate(2026, [1, 2, 3, 4])).toEqual([drittel, drittel, drittel, leer13b]);
        expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
        await ohneAbweichung(alle);
      });
    }
  }

  it("ohne Häkchen bleibt es beim Leistungsende: Rechnung nach dem Zeitraum, alles im März", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-04-05", ...abo, teilleistungen: false });
    expect(await f.buchungstag(id)).toBe("2026-03-31");
    expect(await monate(2026, [1, 2, 3])).toEqual([leer13b, leer13b, voll]);
  });

  it("Januar schon gemeldet: die Freigabe steht trotzdem am 31.01., wie die Buchung zum Tag der Entstehung (#2137)", async () => {
    await f.firma();
    await sql`insert into vat_returns (year, month, kz83, status, source, sent_at, locked_at) values (2026, 1, 0, 'sent', 'manuell', now(), now())`;
    await f.beleg({ datum: "2026-04-05", ...abo });
    expect(await f.erlaeuterung(2026, 1)).toEqual([{ date: "2026-01-31", base: 10_000, tax: 1_900, deductible: 1_900 }]);
    expect(await monate(2026, [1, 2, 3])).toEqual([drittel, drittel, drittel]);
  });

  it("Vorauszahlung unbezahlt: April leer, Mai bis Juli je ein Drittel", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    expect(await f.buchungstag(id)).toBe("2026-04-20");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([leer13b, drittel, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Vorauszahlung ganz bezahlt am 25.04.: alles im April", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -30_000, "2026-04-25");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([voll, leer13b, leer13b, leer13b]);
    expect(await f.erlaeuterung(2026, 4)).toEqual([{ date: "2026-04-25", base: 30_000, tax: 5_700, deductible: 5_700 }]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2026, 4],
      [2026, 5],
      [2026, 6],
      [2026, 7],
    ]);
  });

  it("Vorauszahlung halb bezahlt: April die Hälfte, Mai nichts, Juni bis zwei Drittel, Juli der Rest", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -15_000, "2026-04-25");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([
      { ...leer13b, kz46: 15_000, kz47: 2_850, kz67: 2_850 },
      leer13b,
      { ...leer13b, kz46: 5_000, kz47: 950, kz67: 950 },
      drittel,
    ]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("monatliche Zahlung je Teilleistung: je Monat ein Drittel, die Erläuterung aus der Freigabe zum Monatsende", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    for (const tag of ["2026-05-15", "2026-06-15", "2026-07-15"]) await f.zahlung(id, -10_000, tag);
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([leer13b, drittel, drittel, drittel]);
    expect(await f.erlaeuterung(2026, 5)).toEqual([{ date: "2026-05-31", base: 10_000, tax: 1_900, deductible: 1_900 }]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Rechnung mitten im Zeitraum, am 20.02. ganz bezahlt: Januar ein Drittel, Februar der Rest, März nichts", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-02-15", ...abo });
    expect(await f.buchungstag(id)).toBe("2026-01-31");
    await f.zahlung(id, -30_000, "2026-02-20");
    expect(await monate(2026, [1, 2, 3])).toEqual([drittel, { ...leer13b, kz46: 20_000, kz47: 3_800, kz67: 3_800 }, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2026, 1],
      [2026, 2],
      [2026, 3],
    ]);
  });

  it("Quartalszahler: Februar bis April, im ersten Quartal zwei Drittel, im zweiten eines", async () => {
    await f.firma();
    await f.beleg({ datum: "2026-01-20", von: "2026-02-01", bis: "2026-04-30", netto: 30_000, teilleistungen: true });
    expect(await f.monat(2026, 41)).toEqual({ ...leer13b, kz46: 20_000, kz47: 3_800, kz67: 3_800 });
    expect(await f.monat(2026, 42)).toEqual(drittel);
  });

  it("Kleinunternehmer: Kz 46 und 47 je Monat, keine Vorsteuer", async () => {
    await f.firma({ kleinunternehmer: true });
    await f.beleg({ datum: "2026-04-05", ...abo });
    const ohneVorsteuer = { ...drittel, kz67: 0 };
    expect(await monate(2026, [1, 2, 3])).toEqual([ohneVorsteuer, ohneVorsteuer, ohneVorsteuer]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Privatanteil 30 %: Kz 67 je Monat 13,30 €; Teilabzug 50 %: je Monat 9,50 €", async () => {
    await f.firma();
    await f.beleg({ datum: "2026-04-05", ...abo, privatanteil: 30 });
    expect(await monate(2026, [1, 2, 3])).toEqual([1, 2, 3].map(() => ({ ...drittel, kz67: 1_330 })));
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([[2026, 1]]);

    await f.firma();
    await f.beleg({ datum: "2026-04-05", ...abo, vorsteuerAnteil: 5_000 });
    expect(await monate(2026, [1, 2, 3])).toEqual([1, 2, 3].map(() => ({ ...drittel, kz67: 950 })));
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Aufteilung auf zwei Kategorien: je Monat ein Drittel der Summe", async () => {
    await f.firma();
    await f.beleg({
      datum: "2026-04-05",
      ...abo,
      aufteilung: [
        { category: "software", net: 20_000 },
        { category: "werbung", net: 10_000 },
      ],
    });
    expect(await monate(2026, [1, 2, 3])).toEqual([drittel, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([[2026, 3]]);
  });

  it("Beginn mitten im Monat, 15.01. bis 14.04.: Februar, März und April je ein Drittel", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-05-05", von: "2026-01-15", bis: "2026-04-14", netto: 30_000, teilleistungen: true });
    expect(await f.buchungstag(id)).toBe("2026-02-28");
    expect(await monate(2026, [1, 2, 3, 4, 5])).toEqual([leer13b, drittel, drittel, drittel, leer13b]);
  });

  it("Jahreswechsel: November bis Februar, Rechnung im März 2027, je Monat ein Viertel", async () => {
    await f.firma();
    // Gebucht im März 2027, wenn die Rechnung da ist: Freigaben in ein Jahr nach heute warteten sonst auf ihren Tag (#2201)
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-05T12:00:00Z") });
    const id = await f
      .beleg({ datum: "2027-03-05", von: "2026-11-01", bis: "2027-02-28", netto: 40_000, teilleistungen: true })
      .finally(() => vi.useRealTimers());
    expect(await f.buchungstag(id)).toBe("2026-11-30");
    const viertel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
    expect([...(await monate(2026, [11, 12])), ...(await monate(2027, [1, 2, 3]))]).toEqual([viertel, viertel, viertel, viertel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung([
      [2026, 12],
      [2027, 1],
    ]);
  });

  it("abgeschlossenes Jahr: keine Freigabe dorthin, der Rest bleibt geparkt bis zur Zahlung", async () => {
    await f.firma();
    await sql`insert into year_closings (year) values (2027)`;
    const id = await f.beleg({ datum: "2026-11-05", von: "2026-11-01", bis: "2027-02-28", netto: 40_000, teilleistungen: true });
    const viertel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
    expect(await monate(2026, [11, 12])).toEqual([viertel, viertel]);
    expect(await f.parkstand()).toEqual({ ust: 3_800, vorsteuer: 3_800 });
    await f.zahlung(id, -40_000, "2026-12-20");
    expect(await monate(2026, [11, 12])).toEqual([viertel, { ...leer13b, kz46: 30_000, kz47: 5_700, kz67: 5_700 }]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Fremdwährung und Gutschrift: das Buchen lehnt ab", async () => {
    await f.firma();
    const fremd = await f.beleg({ datum: "2026-04-05", ...abo, fremd: { currency: "SEK", exchangeRate: "11,25" }, entwurf: true });
    const documents = await import("../belege/index.ts");
    await expect(documents.bookDocument(actor, fremd)).rejects.toThrow(/Teilleistungen in Fremdwährung/);
    const gutschrift = await f.beleg({ datum: "2026-04-05", ...abo, netto: -30_000, entwurf: true });
    await expect(documents.bookDocument(actor, gutschrift)).rejects.toThrow(/Teilleistungen.*Gutschrift/);
  });

  it("Schemafehler: Häkchen ohne EU-Leistung, ohne Zeitraum, in nur einem Monat, ohne ganze Monate oder mit mehr als 60 Teilleistungen", async () => {
    await f.firma();
    const fehler = /teilleistungen13b/;
    await expect(f.beleg({ datum: "2026-04-05", ...abo, rc: "drittland", entwurf: true })).rejects.toThrow(fehler);
    await expect(f.beleg({ datum: "2026-04-05", ...abo, von: null, entwurf: true })).rejects.toThrow(fehler);
    await expect(f.beleg({ datum: "2026-04-05", ...abo, von: "2026-01-15", bis: "2026-02-10", entwurf: true })).rejects.toThrow(fehler);
    await expect(f.beleg({ datum: "2026-04-05", ...abo, von: "2026-01-15", bis: "2026-03-31", entwurf: true })).rejects.toThrow(/ganze Monate/);
    await expect(f.beleg({ datum: "2026-04-05", ...abo, von: "2026-01-01", bis: "2031-01-31", entwurf: true })).rejects.toThrow(fehler);
    // 60 Monate gehen
    await f.beleg({ datum: "2026-04-05", ...abo, von: "2026-01-01", bis: "2030-12-31", entwurf: true });
  });
});
