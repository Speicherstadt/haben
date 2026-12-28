import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sendetVoranmeldung } from "../../components/uebersicht-umsatzsteuer.ts";
import type { UebersichtDaten } from "../../components/UebersichtKennzahlen.tsx";
import { protokollEintragen } from "../db/test-protokoll.ts";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../test-db.ts";

// Der Test führt den Handler von getOverview aus und ersetzt die HTTP-Laufzeit.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const kette = { middleware: () => kette, validator: () => kette, handler: (fn: unknown) => fn };
    return kette;
  },
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {}, readMiddleware: {} }));

/*
 * Review, Runde 2: bis Ende 2025 regelbesteuert, seit Januar 2026 Kleinunternehmer; die Voranmeldung für Dezember 2025 fehlt noch.
 * Die Aufgaben zum ELSTER-Zertifikat und zu den Firmendaten entfallen nur, solange „keine frühere Voranmeldung überfällig ist“
 * (docs/einrichtung.md, Kleinunternehmer, Zeile „Übersicht“).
 */
describe.skipIf(!testDatabaseUrl)("Review, Runde 2: Kleinunternehmer mit überfälliger Voranmeldung aus der Regelbesteuerung (Postgres)", () => {
  let sql: postgres.Sql;
  let vat: typeof import("./vat.ts");

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T10:00:00Z") });
    sql = await setupTestDb();
    await leeren(sql)`truncate journal_lines, journal_entries, vat_returns, vat_frequencies, company cascade`;
    await sql`insert into company (id, name, kleinunternehmer) values (1, 'Testfirma', false)`;
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
    const eintrag = (at: string, kleinunternehmer: boolean) => ({
      at: `${at}T12:00:00Z`,
      tableName: "company",
      rowId: "1",
      action: "UPDATE",
      newValue: { kleinunternehmer },
    });
    await protokollEintragen(sql, [eintrag("2024-01-10", false), eintrag("2026-01-01", true)]);
    await sql`update company set kleinunternehmer = true`;
    // Leistung im Dezember 2025 zu 19 %: 100,00 € und 19,00 € Umsatzsteuer
    await sql.begin(async (tx) => {
      const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values ('2025-12-12', 'Beratung', 'import', gen_random_uuid(), 'SKR03') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit, tax_code) values
        (${e!.id}, '1200', 11900, 0, null), (${e!.id}, '8400', 0, 10000, 'USt19'), (${e!.id}, '1776', 0, 1900, null)`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });
    vat = await import("./vat.ts");
  }, 60_000);

  afterAll(async () => {
    vi.useRealTimers();
    await sql?.end();
  }, 60_000);

  it("Die Übersicht verlangt Zertifikat und Firmendaten, solange die Voranmeldung für Dezember überfällig ist", async () => {
    const uebersicht = await vat.getOverview();
    expect(uebersicht).toMatchObject({ kleinunternehmer: true, schuldetSelbst: false, certificate: null });
    expect(uebersicht.fristenUeberfaellig.map((f) => f.id)).toContain("ustva-2025-12");
    expect(sendetVoranmeldung(uebersicht as unknown as UebersichtDaten)).toBe(true);
  }, 60_000);
});
