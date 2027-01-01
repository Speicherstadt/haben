import { ACCOUNTS } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b } from "./test-13b-vorher.ts";

/*
 * EÜR, DATEV-Formel und DATEV-Export mit der geparkten Steuer nach § 13b (#2181): SKR03 1725 / SKR04 3865 („Umsatzsteuer
 * in Folgeperiode fällig“) und die Vorsteuer § 13b auf 1548 / 1434 sind Bestandskonten. Die EÜR muss genau so aussehen wie
 * ohne Parken (die Steuer nach § 13b ist keine Ausgabe, § 11 Abs. 2 EStG; nur ein privater Teil zählt als Umsatzsteuer
 * auf die Entnahme), die Gegenprobe nach der DATEV-Formel darf bei offenem Parkstand am 31.12. nicht abweichen, und im
 * Stapel steht das Konto ohne BU-Schlüssel (kein Automatikkonto).
 */
describe.skipIf(!testDatabaseUrl)("EÜR und DATEV mit der geparkten Steuer nach § 13b (Postgres, #2181)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let euerJournal: typeof import("./euer-journal.ts");
  let abgleich: typeof import("./abgleich.ts");
  let datev: typeof import("./datev-export.ts");
  const actor = "euer-13b-parken";
  const inhaber = { id: actor, role: "inhaber" as const, festhalten: true };

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    euerJournal = await import("./euer-journal.ts");
    abgleich = await import("./abgleich.ts");
    datev = await import("./datev-export.ts");
  }, 60_000);

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await sql?.end();
  });

  /** Heute in Haben (today()): nur die Uhr der App */
  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T12:00:00Z`) });

  const zeilen = async (year: number) => (await euerJournal.euerAusJournal(year)).summe.zeilen;

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const privatanteil of [0, 30]) {
      it(`${kontenrahmen}${privatanteil ? ", Privatanteil 30 %" : ""}: EÜR wie ohne Parken, im Jahr der Zahlung`, async () => {
        const ergebnis = async (von: string | null, bis: string | null) => {
          await f.firma({ kontenrahmen });
          const id = await f.beleg({ datum: "2026-12-10", von, bis, privatanteil });
          const unbezahlt = await zeilen(2026);
          await f.zahlung(id, -100_000, "2027-01-15");
          return { unbezahlt, y26: await zeilen(2026), y27: await zeilen(2027) };
        };
        const geparkt = await ergebnis("2027-01-01", "2027-01-31");
        expect(geparkt.y26).toEqual({});
        expect(geparkt).toEqual(await ergebnis(null, null));
      });
    }

    it(`${kontenrahmen}: DATEV-Formel ohne Abweichung bei offenem Parkstand am 31.12.`, async () => {
      await f.firma({ kontenrahmen });
      amTag("2026-12-10");
      await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
      // Die Umbuchung ins neue Jahr bucht der stündliche Lauf an ihrem Tag (#2201)
      amTag("2027-01-31");
      const { runDueFreigaben } = await import("../umsatzsteuer/index.ts");
      expect(await runDueFreigaben("2027-01-31")).toEqual({ gebucht: 1, fehler: [] });
      expect(await f.parkstand("2026-12-31")).toEqual({ ust: 19_000, vorsteuer: 19_000 });
      expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2026)).zeilen)).toEqual([]);
      expect(abgleich.abweichungen((await abgleich.euerAbgleich(2027)).zeilen)).toEqual([]);
    });

    it(`${kontenrahmen}: im DATEV-Stapel das Konto „in Folgeperiode fällig“ ohne BU-Schlüssel, Buchung und Umbuchung`, async () => {
      await f.firma({ kontenrahmen });
      await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003", personenkontenAb: null }, new Date(2026, 0, 1));
      await f.beleg({ datum: "2026-11-20" });
      const { bytes } = await datev.datevExport(2026, new Date(2027, 1, 4), inhaber);
      const konto = ACCOUNTS[kontenrahmen].ustRcNochNichtEntstanden;
      const zeilen = parseDatevBuchungsstapel(bytes).bookings.filter((b) => b.account === konto || b.contraAccount === konto);
      expect(zeilen.map((b) => ({ datum: b.date, betrag: b.amount, bu: b.buKey })).sort((x, y) => x.datum.localeCompare(y.datum))).toEqual([
        { datum: "2026-11-20", betrag: 19_000, bu: "" },
        { datum: "2026-12-31", betrag: 19_000, bu: "" },
      ]);
    });
  }
});
