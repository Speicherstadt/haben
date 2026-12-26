import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { FAELLE, kost1Korrektur, LEHRE, minus, type Position } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Zahlungen je KOST1, wenn danach etwas aufgehoben wird (#4268): Jede bleibt nach den Erlösen verteilt, die bei ihr galten. Maßstab
 * ist dieselbe Rechnung ohne Leistungsdatum, dort bucht jede Zahlung für sich.
 */
describe.skipIf(!testDatabaseUrl)("Verrechnung, Zahlung oder Ausfall aufgehoben, Umsatzsteuer je Kostenstelle (Postgres)", () => {
  const u = umgebung();
  const { firma, beleg, rechnung, korrektur, verrechne, zahle, steuer } = kost1Korrektur(u);
  const IST = FAELLE.filter((f) => f.versteuerung === "ist");
  const MIT_LEISTUNG_ODER_IST = FAELLE.filter((f) => f.leistung || f.versteuerung === "ist");
  const aufSieben: Position[] = [minus(LEHRE), { ...LEHRE, satz: 700 }];

  async function storniere(id: string, ...erstattet: number[]) {
    const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-10");
    for (const [i, betrag] of erstattet.entries()) await zahle(storno.id, -betrag, `2026-10-${12 + i}`);
    return storno.id;
  }
  const hebeZahlungAuf = async (transactionId: string, datum: string) => {
    const [zeile] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await u.bank.reverseAllocation(actor, zeile!.id, datum);
  };

  // 190,00 € bei „PV“ aus 1.190,00 €, davon bleiben nach 500,00 € Erstattung 110,17 €
  it.each(MIT_LEISTUNG_ODER_IST)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Auch ohne neuen Steuersatz nimmt die Teilerstattung nach dem Storno die Steuer bei der richtigen KOST1 zurück",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const verrechnung = await verrechne(id, await korrektur(id), 11_900);
      await zahle(id, 119_000, "2026-10-05");
      await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-08");
      const storno = await storniere(id, 50_000);
      expect((await steuer()).faellig).toEqual({ PV: 11_017 });
      await zahle(storno, -69_000, "2026-10-14");
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );

  // Die zweite Korrektur nimmt 100,00 € zu 7 % zurück; von den 107,00 € sind 50,00 € erstattet, also 3,27 € von 7,00 €
  it.each(IST)(
    "$kontenrahmen/ist, Leistung $leistung: Eine zweite Korrektur nimmt den neuen Satz zurück und wird zum Teil erstattet",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const verrechnung = await verrechne(id, await korrektur(id, aufSieben), 1_200);
      await zahle(id, 129_700, "2026-10-05");
      await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-08");
      const zweite = await beleg([{ ...LEHRE, netto: -10_000, satz: 700 }], "2026-10-09", id);
      await zahle(zweite, -5_000, "2026-10-12");
      expect((await steuer()).faellig).toEqual({ PV: 19_000, LEHRE: 373 });
      await zahle(zweite, -5_700, "2026-10-13");
      expect((await steuer()).faellig).toEqual({ PV: 19_000 });
    },
    60_000,
  );

  // 648,50 € der 1.297,00 € bezahlt: 95,00 € und 3,50 €. Nach 250,00 € Erstattung bleiben 398,50 €, also 58,38 € und 2,15 €
  it.each(IST)(
    "$kontenrahmen/ist, Leistung $leistung: Ein Forderungsausfall, den man erst nach der Verrechnung aufhebt, zählt nicht als letzte Zahlung",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const verrechnung = await verrechne(id, await korrektur(id, aufSieben), 1_200);
      await zahle(id, 64_850, "2026-10-05");
      await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, date: "2026-10-06" });
      await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-08");
      const [ausfall] = await u.sql<{ id: string }[]>`select id from write_offs where invoice_id = ${id}`;
      await u.bank.reverseWriteOff(actor, ausfall!.id, "2026-10-09");
      const storno = await storniere(id, 25_000);
      expect((await steuer()).faellig).toEqual({ PV: 5_838, LEHRE: 215 });
      await zahle(storno, -39_850, "2026-10-14");
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );

  it.each(IST)(
    "$kontenrahmen/ist, Leistung $leistung: Wird die Zahlung nach der Verrechnung aufgehoben, bleibt die davor verteilt, wie sie gebucht ist",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      await zahle(id, 65_450, "2026-09-10");
      await verrechne(id, await korrektur(id), 11_900);
      const spaeter = await zahle(id, 23_800, "2026-10-05");
      expect((await steuer()).faellig).toEqual({ PV: 14_250 });
      await hebeZahlungAuf(spaeter, "2026-10-06");
      expect((await steuer()).faellig).toEqual({ PV: 9_500, LEHRE: 950 });
      await zahle(id, 53_550, "2026-10-07");
      expect(await steuer()).toEqual({ faellig: { PV: 19_000 }, nichtFaellig: {} });
    },
    60_000,
  );

  // Das Skonto mindert auch den Satz der Korrektur; die Zahlung nach dem Aufheben gleicht das aus
  it.each(MIT_LEISTUNG_ODER_IST)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Skonto nach der Verrechnung, beides aufgehoben, storniert und erstattet",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const verrechnung = await verrechne(id, await korrektur(id, aufSieben), 1_200);
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: "2026-10-05", amount: 2_597 });
      await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-06");
      await zahle(id, 53_432, "2026-10-07");
      const [skonto] = await u.sql<{ id: string }[]>`select id from write_offs where invoice_id = ${id}`;
      await u.bank.reverseWriteOff(actor, skonto!.id, "2026-10-08");
      await storniere(id, 20_000, 33_432);
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );
});
