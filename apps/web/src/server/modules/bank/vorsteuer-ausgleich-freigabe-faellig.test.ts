import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * Freigaben ins Folgejahr erst an ihrem Tag (#2201): Vor dem Anteil eines Ausgleichs nach § 13b holt
 * `faelligeFreigabenNachholen` (vorsteuer-ausgleich.ts) eine fällige Freigabe zuerst nach. Sonst zöge die Zahlung nach dem
 * Tag die wartende Steuer in ihren eigenen Monat, und freigabe13bNachziehen bucht sie danach zum Tag nach und am Tag der Zahlung wieder zurück.
 * Die Kennzahlen je Monat bleiben gleich, die Erläuterung (und das Journal, der DATEV-Export) des Zahlungsmonats nicht.
 */
describe.skipIf(!testDatabaseUrl)("Zahlung nach dem Tag, bevor der Lauf gebucht hat (§ 13b, #2201)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  const actor = "freigabe-faellig-ausgleich";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
  }, 60_000);

  afterEach(() => vi.useRealTimers());
  afterAll(async () => {
    await sql?.end();
  });

  const amTag = (tag: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${tag}T12:00:00Z`) });

  it("Leistung im Januar, im Dezember gebucht, im Februar bezahlt: der Februar bleibt ohne Umbuchung", async () => {
    await f.firma();
    amTag("2026-12-10");
    const id = await f.beleg({ datum: "2026-12-10", von: "2027-01-01", bis: "2027-01-31" });
    amTag("2027-02-10");
    await f.zahlung(id, -100_000, "2027-02-05");
    expect(await f.erlaeuterung(2027, 1)).toEqual([{ date: "2027-01-31", base: 100_000, tax: 19_000, deductible: 19_000 }]);
    expect(await f.erlaeuterung(2027, 2)).toEqual([]);
    expect(await f.monat(2027, 2)).toEqual(leer13b);
    const zeilen = await sql`select count(*)::int as n from journal_entries e join journal_lines l on l.entry_id = e.id
      where e.source_type = 'allocation' and l.account in ('1787', '3837', '1577', '1407')`;
    expect(Number(zeilen[0]!.n)).toBe(0);
  });
});
