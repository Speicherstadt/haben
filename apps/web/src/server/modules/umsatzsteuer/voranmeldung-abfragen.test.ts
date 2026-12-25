import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Mit einer Abfrage je Rechnung brauchte die Voranmeldung bei 5.000 Rechnungen über 9.000 Abfragen und mehrere Sekunden
describe.skipIf(!testDatabaseUrl)("Voranmeldung: gleich viele Abfragen bei mehr Rechnungen (Postgres)", () => {
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb({ freshDb: true });
    const { testdatenAnlegen } = await import("../../testdaten/anlegen.ts");
    await testdatenAnlegen();
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("lädt die Rechnungen des Zeitraums gesammelt und rechnet dieselben Kennzahlen", async () => {
    const { db } = await import("../../db/index.ts");
    const { computeVatFigures } = await import("./index.ts");
    const { vervielfachen } = await import("../../testdaten/vervielfachen.ts");
    const [zahlung] = await sql<{ jahr: number; monat: number }[]>`
      select extract(year from booking_date)::int as jahr, extract(month from booking_date)::int as monat from bank_transactions where amount > 0`;
    const auswahl = vi.spyOn(db, "select");
    const zaehlen = async () => {
      auswahl.mockClear();
      const kennzahlen = await computeVatFigures({ year: zahlung!.jahr, month: zahlung!.monat }, db);
      return { kennzahlen, abfragen: auswahl.mock.calls.length };
    };
    const wenige = await zaehlen();
    await vervielfachen(sql, 60);
    const viele = await zaehlen();
    // Die 60 Kopien der bezahlten Rechnung liegen je einen Tag früher; mindestens eine fällt in denselben Monat
    expect(viele.kennzahlen.kz81).toBeGreaterThan(wenige.kennzahlen.kz81);
    expect(viele.abfragen).toBeLessThanOrEqual(wenige.abfragen + 2);
  }, 60_000);
});
