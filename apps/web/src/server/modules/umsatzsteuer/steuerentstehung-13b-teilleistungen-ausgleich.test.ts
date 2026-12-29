import { ACCOUNTS } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * § 13b mit Teilleistungen je Monat (#2182): Aufhebung, Storno, Verrechnung, bar oder privat bezahlt, Neu erfassen,
 * Sperre, EÜR und DATEV. Erfundener Fall wie in steuerentstehung-13b-teilleistungen.test.ts: Software-Abo über drei
 * Monate, 300,00 € netto, je Monat 100,00 € und 19,00 € Steuer.
 */
describe.skipIf(!testDatabaseUrl)("§ 13b mit Teilleistungen je Monat: Ausgleich, Storno und Auswertungen (#2182)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let bank: typeof import("../bank/index.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let vorgang: typeof import("../auswertungen/abgleich-vorgang.ts");
  const actor = "entstehung-13b-teilleistungen-ausgleich";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    bank = await import("../bank/index.ts");
    cancellation = await import("../belege/cancellation.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    vorgang = await import("../auswertungen/abgleich-vorgang.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const drittel = { ...leer13b, kz46: 10_000, kz47: 1_900, kz67: 1_900 };
  const minusDrittel = { ...leer13b, kz46: -10_000, kz47: -1_900, kz67: -1_900 };
  const voll = { ...leer13b, kz46: 30_000, kz47: 5_700, kz67: 5_700 };
  const abo = { von: "2026-01-01", bis: "2026-03-31", netto: 30_000, teilleistungen: true } as const;
  const vorab = { datum: "2026-04-20", von: "2026-05-01", bis: "2026-07-31", netto: 30_000, teilleistungen: true } as const;

  const monate = async (year: number, months: number[]) => {
    const ergebnis = [];
    for (const month of months) ergebnis.push(await f.monat(year, month));
    return ergebnis;
  };

  async function ohneAbweichung(year: number, months: number[]) {
    for (const month of months) {
      expect(
        (await abgleich.vatAbgleich({ year, month })).zeilen.filter((z) => z.journal !== z.quelle),
        `${year}-${month}`,
      ).toEqual([]);
    }
    expect(
      (await abgleich.euerAbgleich(year)).zeilen.filter((z) => z.journal !== z.quelle),
      `EÜR ${year}`,
    ).toEqual([]);
    expect(await vorgang.vorgangZeilen(year), `Vorgänge ${year}`).toEqual([]);
  }

  it("Aufhebung der Vorauszahlung im Mai: April behält, Mai gibt zurück bis auf ein Drittel, Juni und Juli je eines", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    const zuordnung = await f.zahlung(id, -30_000, "2026-04-25");
    await bank.reverseAllocation(actor, zuordnung, "2026-05-10");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([voll, { ...leer13b, kz46: -20_000, kz47: -3_800, kz67: -3_800 }, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung(2026, [4, 5, 6, 7]);
  });

  it("Aufhebung im selben Monat wie die Zahlung: wie ohne Zahlung", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    const zuordnung = await f.zahlung(id, -30_000, "2026-04-25");
    await bank.reverseAllocation(actor, zuordnung, "2026-04-28");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([leer13b, drittel, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // Eine Zahlung nach einer Teilleistung zählt für deren Monat nicht als Vorauszahlung, auch wenn sie zuerst zugeordnet wird
  it("Zahlung vom Juli zuerst zugeordnet, dann die vom April: April ein Drittel, Mai nichts, Juni und Juli je eines", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await f.zahlung(id, -20_000, "2026-07-10");
    await f.zahlung(id, -10_000, "2026-04-25");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([drittel, leer13b, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    await ohneAbweichung(2026, [4, 5, 6, 7]);
  });

  it("Storno vor dem Zeitraum ohne Zahlung: kein Monat behält etwas", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await cancellation.cancelDocument(actor, id, { reason: "falscher Beleg" }, "2026-04-25");
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([leer13b, leer13b, leer13b, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  /** Voranmeldung der Monate gesendet: Der Storno geht dann nicht mehr zur Belegbuchung zurück (cancellationDate) */
  const gemeldet = async (...months: number[]) => {
    for (const month of months)
      await sql`insert into vat_returns (year, month, kz83, status, source, sent_at, locked_at) values (2026, ${month}, 0, 'sent', 'manuell', now(), now())`;
  };

  it("Storno mitten im Zeitraum, April und Mai gemeldet: Mai bleibt, der Storno mindert im Juni, Juli leer", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await gemeldet(4, 5);
    await cancellation.cancelDocument(actor, id, { reason: "gekündigt" }, "2026-06-10");
    expect(await monate(2026, [5, 6, 7])).toEqual([drittel, minusDrittel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Storno nach dem Zeitraum, April bis Juli gemeldet: die Monate bleiben, der Storno mindert im August", async () => {
    await f.firma();
    const id = await f.beleg(vorab);
    await gemeldet(4, 5, 6, 7);
    await cancellation.cancelDocument(actor, id, { reason: "falscher Beleg" }, "2026-08-15");
    expect(await monate(2026, [5, 6, 7, 8])).toEqual([drittel, drittel, drittel, { ...leer13b, kz46: -30_000, kz47: -5_700, kz67: -5_700 }]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Verrechnung mit einer Gutschrift vor dem Zeitraum: ihr Anteil im April, der Mai ergänzt bis zu einem Drittel", async () => {
    await f.firma();
    const rechnung = await f.beleg(vorab);
    const gutschrift = await f.beleg({ datum: "2026-04-22", von: null, bis: null, netto: -6_000 });
    await bank.settleDocuments(actor, { documentId: rechnung, counterDocumentId: gutschrift, amount: 6_000, date: "2026-04-25", note: "Gutschrift" });
    // April: der verrechnete Anteil der Rechnung (60,00 €) und die Gutschrift selbst heben sich auf
    expect(await monate(2026, [4, 5, 6, 7])).toEqual([leer13b, { ...leer13b, kz46: 4_000, kz47: 760, kz67: 760 }, drittel, drittel]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("bar bezahlt am 15.02., Rechnung vom selben Tag: Januar ein Drittel, der Rest zum Belegdatum", async () => {
    await f.firma();
    const cash = await import("../bank/cash.ts");
    await cash.createCashEntry(actor, { kind: "einlage", date: "2026-01-02", amount: 100_000 }, "2026-01-02");
    const id = await f.beleg({ datum: "2026-02-15", ...abo, payment: "kasse" });
    expect(await f.buchungstag(id)).toBe("2026-01-31");
    expect(await monate(2026, [1, 2, 3])).toEqual([drittel, { ...leer13b, kz46: 20_000, kz47: 3_800, kz67: 3_800 }, leer13b]);
    expect(await f.erlaeuterung(2026, 2)).toEqual([{ date: "2026-02-15", base: 20_000, tax: 3_800, deductible: 3_800 }]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    const [kasse] = await sql`select date::text as date, amount from cash_entries where document_id = ${id}`;
    expect({ date: kasse!.date, amount: kasse!.amount }).toEqual({ date: "2026-02-15", amount: -30_000 });
    await ohneAbweichung(2026, [1, 2, 3]);
  });

  it("privat bezahlt nach dem Zeitraum: je Monat ein Drittel, die Zahlung im April", async () => {
    await f.firma({ kontenrahmen: "SKR04" });
    const id = await f.beleg({ datum: "2026-04-05", ...abo, payment: "privat" });
    expect(await f.buchungstag(id)).toBe("2026-01-31");
    expect(await monate(2026, [1, 2, 3, 4])).toEqual([drittel, drittel, drittel, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    const [zahlung] = await sql`select date::text as date from journal_entries where source_type = 'belegzahlung' and source_id = ${id}`;
    expect(zahlung!.date).toBe("2026-04-05");
    await ohneAbweichung(2026, [1, 2, 3, 4]);
  });

  it("bar bezahlt vor dem Ende des ersten Monats: alles im Monat der Zahlung, ohne Parken", async () => {
    await f.firma();
    const cash = await import("../bank/cash.ts");
    await cash.createCashEntry(actor, { kind: "einlage", date: "2026-01-02", amount: 100_000 }, "2026-01-02");
    const id = await f.beleg({ datum: "2026-01-05", ...abo, payment: "kasse" });
    expect(await f.buchungstag(id)).toBe("2026-01-05");
    expect(await monate(2026, [1, 2, 3])).toEqual([voll, leer13b, leer13b]);
    const [park] = await sql`select count(*)::int as n from journal_lines where account in ('1725', '3865')`;
    expect(park!.n).toBe(0);
  });

  it("privat bezahlt ohne Lieferanten aus den Kontakten bei DATEV-Personenkonten: eine Buchung zum Belegdatum wie bisher", async () => {
    await f.firma();
    await sql`update company set datev_personenkonten_ab = 2026`;
    const id = await f.beleg({ datum: "2026-04-05", ...abo, payment: "privat" });
    expect(await f.buchungstag(id)).toBe("2026-04-05");
    expect(await monate(2026, [1, 2, 3, 4])).toEqual([leer13b, leer13b, leer13b, voll]);
  });

  it("Neu erfassen übernimmt das Häkchen; am gebuchten Beleg lässt es sich nicht mehr ändern", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-04-05", ...abo });
    await expect(sql`update documents set teilleistungen_13b = false where id = ${id}`).rejects.toThrow();
    await cancellation.cancelDocument(actor, id, { reason: "falscher Lieferant" }, "2026-04-10");
    const neu = await cancellation.reenterDocument(actor, id);
    const [doc] = await sql`select teilleistungen_13b from documents where id = ${neu}`;
    expect(doc!.teilleistungen_13b).toBe(true);
  });

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`${kontenrahmen}: EÜR wie ohne Häkchen, die Steuer nach § 13b ist keine Ausgabe`, async () => {
      const euerJournal = await import("../auswertungen/euer-journal.ts");
      const ergebnis = async (teilleistungen: boolean) => {
        await f.firma({ kontenrahmen });
        const id = await f.beleg({ datum: "2026-04-05", ...abo, teilleistungen, privatanteil: 30 });
        await f.zahlung(id, -30_000, "2026-04-20");
        return (await euerJournal.euerAusJournal(2026)).summe.zeilen;
      };
      expect(await ergebnis(true)).toEqual(await ergebnis(false));
      await ohneAbweichung(2026, [1, 2, 3, 4]);
    });

    it(`${kontenrahmen}: im DATEV-Stapel die Belegbuchung und je Monat eine Freigabe auf „in Folgeperiode fällig“`, async () => {
      const datev = await import("../auswertungen/datev-export.ts");
      await f.firma({ kontenrahmen });
      await datev.saveDatevNumbers(actor, { beraterNr: "29098", mandantNr: "55003", personenkontenAb: null }, new Date(2026, 0, 1));
      await f.beleg({ datum: "2026-04-05", ...abo });
      const { bytes } = await datev.datevExport(2026, new Date(2027, 1, 4), { id: actor, role: "inhaber", festhalten: true });
      const konto = ACCOUNTS[kontenrahmen].ustRcNochNichtEntstanden;
      const zeilen = parseDatevBuchungsstapel(bytes).bookings.filter((b) => b.account === konto || b.contraAccount === konto);
      expect(
        zeilen.map((b) => ({ datum: b.date, betrag: b.amount, bu: b.buKey })).sort((x, y) => x.datum.localeCompare(y.datum) || x.betrag - y.betrag),
      ).toEqual([
        { datum: "2026-01-31", betrag: 1_900, bu: "" },
        { datum: "2026-01-31", betrag: 5_700, bu: "" },
        { datum: "2026-02-28", betrag: 1_900, bu: "" },
        { datum: "2026-03-31", betrag: 1_900, bu: "" },
      ]);
      expect(await vorgang.vorgangZeilen(2026)).toEqual([]);
    });
  }
});
