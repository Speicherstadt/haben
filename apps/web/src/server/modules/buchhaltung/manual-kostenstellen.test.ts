import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * KOST1 und KOST2 je Zeile einer Buchung von Hand (#4521): im Journal, in der Auswertung je Kostenstelle, in der EÜR und im
 * DATEV-Stapel, auch mit verschiedenen Kostenstellen in Soll und Haben und nach dem Storno.
 */

const KONTEN = {
  SKR03: { werbung: "4600", telefon: "4920", privat: "1800", erloese19: "8400", ust19: "1776", gesellschafter: "0730", kapital: "0800" },
  SKR04: { werbung: "6600", telefon: "6805", privat: "2100", erloese19: "4400", ust19: "3806", gesellschafter: "3510", kapital: "2900" },
} as const;
type Kontenrahmen = keyof typeof KONTEN;

describe.skipIf(!testDatabaseUrl)("Buchung von Hand mit Kostenstellen je Zeile (Postgres)", () => {
  let sql: postgres.Sql;
  let manual: typeof import("./manual.ts");
  let stellen: typeof import("../kostenstellen/index.ts");
  let bericht: typeof import("../auswertungen/kostenstellen-bericht.ts").kostenstellenBericht;
  let datevExport: typeof import("../auswertungen/datev-export.ts").datevExport;
  const actor = "test-user";
  const today = "2026-10-04";
  const jahr = { von: "2026-01-01", bis: "2026-12-31", seite: 1 };

  beforeAll(async () => {
    sql = await setupTestDb();
    manual = await import("./manual.ts");
    stellen = await import("../kostenstellen/index.ts");
    bericht = (await import("../auswertungen/kostenstellen-bericht.ts")).kostenstellenBericht;
    datevExport = (await import("../auswertungen/datev-export.ts")).datevExport;
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function setup(kontenrahmen: Kontenrahmen, versteuerung: "ist" | "soll" = "ist", rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") {
    await leeren(sql)`truncate journal_lines, journal_entries, cost_centers, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform, datev_berater_nr, datev_mandant_nr)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform}, '29098', '55003')`;
    return {
      laden: await stellen.createCostCenter(actor, { dimension: "kost1", code: "LADEN", name: "Laden" }),
      werkstatt: await stellen.createCostCenter(actor, { dimension: "kost1", code: "WERKSTATT", name: "Werkstatt" }),
      p1: await stellen.createCostCenter(actor, { dimension: "kost2", code: "P1", name: "Projekt 1" }),
    };
  }

  const zeilen = async (id: string) =>
    (await sql`select account, (debit - credit)::int as saldo, kost1, kost2 from journal_lines where entry_id = ${id} order by debit desc, credit desc`).map(
      (l) => [l.account, l.saldo, l.kost1, l.kost2],
    );

  /** Aufwand (+) und Ertrag (−) je Kostenstelle, ohne Nullen */
  const jeKostenstelle = async (modus?: "euer") =>
    Object.fromEntries(
      (await bericht({ ...jahr, modus })).gruppen
        .map((g) => [`${g.kost1 ?? "ohne"}/${g.kost2 ?? "ohne"}`, g.betrag - g.ertrag] as const)
        .filter(([, saldo]) => saldo !== 0)
        .sort(),
    );

  /** Der Stapel, wie DATEV ihn liest: Die Kennung eines Satzes gilt für Konto und Gegenkonto */
  async function imStapel(konten: readonly string[]) {
    const summen = new Map<string, number>();
    for (const satz of parseDatevBuchungsstapel((await datevExport(2026)).bytes).bookings) {
      const betrag = satz.side === "S" ? satz.amount : -satz.amount;
      for (const [konto, saldo] of [
        [satz.account, betrag],
        [satz.contraAccount, -betrag],
      ] as const) {
        if (!konten.includes(konto)) continue;
        const key = `${konto} ${satz.costCenter1 || "ohne"}/${satz.costCenter2 || "ohne"}`;
        summen.set(key, (summen.get(key) ?? 0) + saldo);
      }
    }
    return Object.fromEntries([...summen].filter(([, saldo]) => saldo !== 0).sort());
  }

  describe.each(["SKR03", "SKR04"] as const)("%s", (kr) => {
    const k = KONTEN[kr];

    it("teilt eine Ausgabe auf zwei Kostenstellen: Journal, Auswertung, EÜR und DATEV, nach dem Storno nichts übrig", async () => {
      const { laden, werkstatt, p1 } = await setup(kr);
      const id = await manual.createManualEntry(
        actor,
        {
          date: "2026-09-10",
          description: "Anzeige, privat bezahlt",
          lines: [
            { account: k.werbung, debit: 30_000, credit: 0, kost1Id: laden, kost2Id: p1 },
            { account: k.werbung, debit: 20_000, credit: 0, kost1Id: werkstatt },
            { account: k.telefon, debit: 5_000, credit: 0, kost1Id: null, kost2Id: null },
            { account: k.privat, debit: 0, credit: 55_000 },
          ],
        },
        today,
      );
      expect(await zeilen(id)).toEqual([
        [k.werbung, 30_000, "LADEN", "P1"],
        [k.werbung, 20_000, "WERKSTATT", null],
        [k.telefon, 5_000, null, null],
        [k.privat, -55_000, null, null],
      ]);
      const erwartet = { "LADEN/P1": 30_000, "WERKSTATT/ohne": 20_000, "ohne/ohne": 5_000 };
      expect(await jeKostenstelle()).toEqual(erwartet);
      expect(await jeKostenstelle("euer")).toEqual(erwartet);
      expect(await imStapel([k.werbung, k.telefon])).toEqual({
        [`${k.werbung} LADEN/P1`]: 30_000,
        [`${k.werbung} WERKSTATT/ohne`]: 20_000,
        [`${k.telefon} ohne/ohne`]: 5_000,
      });

      const storno = await manual.reverseManualEntry(actor, id, undefined, today);
      expect(await zeilen(storno)).toContainEqual([k.werbung, -30_000, "LADEN", "P1"]);
      expect(await jeKostenstelle()).toEqual({});
      expect(await imStapel([k.werbung, k.telefon])).toEqual({});
    }, 60_000);

    it("bucht mit verschiedenen Kostenstellen in Soll und Haben um, auch auf demselben Konto", async () => {
      const { laden, werkstatt } = await setup(kr, "soll", "gmbh");
      const umbuchung = (soll: string, haben: string) =>
        manual.createManualEntry(
          actor,
          {
            date: "2026-09-11",
            description: "Kostenstelle berichtigen",
            lines: [
              { account: soll, debit: 10_000, credit: 0, kost1Id: werkstatt },
              { account: haben, debit: 0, credit: 10_000, kost1Id: laden },
            ],
          },
          today,
        );
      await umbuchung(k.werbung, k.werbung);
      const zweiKonten = await umbuchung(k.werbung, k.telefon);
      expect(await jeKostenstelle()).toEqual({ "LADEN/ohne": -20_000, "WERKSTATT/ohne": 20_000 });
      const erwartet = { [`${k.telefon} LADEN/ohne`]: -10_000, [`${k.werbung} LADEN/ohne`]: -10_000, [`${k.werbung} WERKSTATT/ohne`]: 20_000 };
      expect(await imStapel([k.werbung, k.telefon])).toEqual(erwartet);
      await manual.reverseManualEntry(actor, zweiKonten, undefined, today);
      expect(await imStapel([k.werbung, k.telefon])).toEqual({ [`${k.werbung} LADEN/ohne`]: -10_000, [`${k.werbung} WERKSTATT/ohne`]: 10_000 });
    }, 60_000);

    it.each(["ist", "soll"] as const)(
      "mit Steuerschlüssel (%s): das Netto trägt beide, die Umsatzsteuer nur KOST1",
      async (versteuerung) => {
        const { laden, p1 } = await setup(kr, versteuerung);
        const id = await manual.createManualEntry(
          actor,
          {
            date: "2026-09-12",
            description: "Private Nutzung der Werkstatt",
            lines: [
              { account: k.privat, debit: 11_900, credit: 0 },
              { account: k.erloese19, debit: 0, credit: 11_900, taxCode: "USt19", kost1Id: laden, kost2Id: p1 },
            ],
          },
          today,
        );
        expect(await zeilen(id)).toEqual([
          [k.privat, 11_900, null, null],
          [k.erloese19, -10_000, "LADEN", "P1"],
          [k.ust19, -1_900, "LADEN", null],
        ]);
        expect(await jeKostenstelle()).toEqual({ "LADEN/P1": -10_000 });
        // Nach EÜR-Datum zählt die vereinnahmte Umsatzsteuer bei ihrer KOST1 mit
        expect(await jeKostenstelle("euer")).toEqual({ "LADEN/P1": -10_000, "LADEN/ohne": -1_900 });
        expect(await imStapel([k.erloese19])).toEqual({ [`${k.erloese19} LADEN/P1`]: -10_000 });
      },
      60_000,
    );

    it("eine Eröffnungsbuchung behält ihre Kostenstellen, am Ergebnis je Kostenstelle ändert sie nichts", async () => {
      const { laden, werkstatt } = await setup(kr, "ist", "gmbh");
      const id = await manual.createManualEntry(
        actor,
        {
          kind: "eroeffnung",
          date: "2026-01-01",
          description: "Eröffnungsbilanz",
          lines: [
            { account: k.gesellschafter, debit: 100_000, credit: 0, kost1Id: laden },
            { account: k.kapital, debit: 0, credit: 100_000, kost1Id: werkstatt },
          ],
        },
        today,
      );
      expect((await zeilen(id)).map(([, , kost1]) => kost1)).toEqual(["LADEN", "WERKSTATT"]);
      expect(await jeKostenstelle()).toEqual({});
      // Zwei Kennungen passen nicht in einen DATEV-Satz; ohne Teilung bräche der Export des Jahres ab
      expect(await imStapel([k.gesellschafter, k.kapital])).toEqual({ [`${k.gesellschafter} LADEN/ohne`]: 100_000, [`${k.kapital} WERKSTATT/ohne`]: -100_000 });
    }, 60_000);
  });

  it("lehnt eine archivierte Kostenstelle und eine aus dem anderen DATEV-Feld ab und bucht dann nichts", async () => {
    const { laden, werkstatt } = await setup("SKR03");
    await stellen.setCostCenterArchived(actor, werkstatt, true);
    const mit = (kost: { kost1Id?: string; kost2Id?: string }) =>
      manual.createManualEntry(
        actor,
        {
          date: "2026-09-10",
          description: "Anzeige, privat bezahlt",
          lines: [
            { account: "4600", debit: 10_000, credit: 0, ...kost },
            { account: "1800", debit: 0, credit: 10_000 },
          ],
        },
        today,
      );
    await expect(mit({ kost1Id: werkstatt })).rejects.toThrow("Die Kostenstelle „WERKSTATT“ ist archiviert.");
    await expect(mit({ kost2Id: laden })).rejects.toThrow("Die Kostenstelle gehört zu KOST1.");
    await expect(mit({ kost1Id: crypto.randomUUID() })).rejects.toThrow("Kostenstelle nicht gefunden.");
    expect(await sql`select 1 from journal_entries`).toHaveLength(0);
  }, 60_000);
});
