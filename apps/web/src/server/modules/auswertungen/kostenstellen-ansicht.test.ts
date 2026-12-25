import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Kostenstellenauswertung über mehrere Jahre (Postgres, #3669)", () => {
  let sql: postgres.Sql;
  let ansicht: typeof import("./kostenstellen-ansicht.ts");
  let euerJahre: typeof import("./kostenstellen-bericht.ts").euerJahre;

  beforeAll(async () => {
    sql = await setupTestDb();
    ansicht = await import("./kostenstellen-ansicht.ts");
    euerJahre = (await import("./kostenstellen-bericht.ts")).euerJahre;
    await leeren(sql)`truncate journal_lines, journal_entries, cost_centers, assets, company cascade`;
    await sql`insert into company (id, name, kontenrahmen) values (1, 'Musterwerkstatt', 'SKR04')`;
    await sql.begin(async (tx) => {
      const [e] = await tx<{ id: string }[]>`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values ('2026-02-02', 'Bürobedarf', 'manuell', gen_random_uuid(), 'SKR04') returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, '6815', 500, 0), (${e!.id}, '1800', 0, 500)`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const euerAusgaben = async (jahre: number[]) => {
    const { euerAusDemJournal } = await import("./euer-quelle.ts");
    const { db } = await import("../../db/index.ts");
    const je = await Promise.all(jahre.map((jahr) => euerAusDemJournal(jahr, db)));
    return je.flatMap((e) => e.ausgaben).reduce((s, z) => s + z.amount, 0);
  };
  const ausgaben = async (suche: Parameters<typeof ansicht.kostenstellenAnsicht>[0]) =>
    (await ansicht.kostenstellenAnsicht(suche, 1)).gruppen.reduce((s, g) => s + g.betrag, 0);
  const frei = (von: string, bis: string) => ({ jahr: 2026, zeitraum: "frei" as const, von, bis, modus: "euer" as const });

  it("rechnet „Alle“ ab dem Jahr vor den ersten Daten: Zahlungen bis 10. Januar zählen dort (§ 11 Abs. 2 Satz 2 EStG)", async () => {
    expect((await euerJahre())[0]).toBe(2025);
    expect(await euerJahre("2025-01-01", "2026-12-31")).toEqual([2025, 2026]);
  });

  it("lässt keine AfA aus Jahren vor der ersten Buchung weg", async () => {
    const { createAsset } = await import("../buchhaltung/assets.ts");
    await createAsset("test", {
      name: "Kamera",
      kind: "sonstiges",
      method: "linear",
      acquisitionDate: "2024-01-10",
      cost: 240_000,
      usefulLifeMonths: 48,
      disposalDate: null,
      note: "",
    } as Parameters<typeof createAsset>[1]);
    expect(await ausgaben(frei("2024-01-01", "2026-12-31"))).toBe(await euerAusgaben([2024, 2025, 2026]));
    expect(await ausgaben({ jahr: 2026, zeitraum: "alle", modus: "euer" })).toBe(await euerAusgaben(await euerJahre()));
    expect((await euerJahre())[0]).toBe(2024);
  });

  it("nennt eine gewählte archivierte Kostenstelle mit Namen, auch ohne Beträge, und zählt alle Kombinationen", async () => {
    await sql`insert into cost_centers (dimension, code, name, created_by, archived_at) values ('kost1', 'ALT', 'Alte Werkstatt', 'test', now())`;
    const daten = await ansicht.kostenstellenAnsicht({ jahr: 2026, kost1: "ALT" }, 1);
    expect(daten.auswahl.kost1).toEqual([{ code: "ALT", name: "Alte Werkstatt", archiviert: true }]);
    expect([daten.gruppen.length, daten.kombinationen]).toEqual([0, 1]);
    const datei = await ansicht.kostenstellenDatei({ jahr: 2026, kost1: "ALT" });
    expect(datei.csv).toContain("KOST1;ALT · Alte Werkstatt");
    expect(datei.filename).toBe("Kostenstellen-2026-01-01-bis-2026-12-31-Musterwerkstatt.csv");
  });

  it("bietet das EÜR-Datum über mehrere Jahre nicht an, wenn die Firma bilanziert", async () => {
    await leeren(sql)`truncate company cascade`;
    await sql`insert into company (id, name, kontenrahmen, rechtsform) values (1, 'Muster GmbH', 'SKR04', 'gmbh')`;
    for (const suche of [frei("2025-01-01", "2026-12-31"), { jahr: 2026, zeitraum: "alle" as const, modus: "euer" as const }]) {
      const daten = await ansicht.kostenstellenAnsicht(suche, 1);
      expect([daten.euerMoeglich, daten.modus]).toEqual([false, "buchung"]);
    }
  });
});
