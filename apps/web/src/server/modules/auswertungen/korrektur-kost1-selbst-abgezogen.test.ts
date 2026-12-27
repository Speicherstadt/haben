import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { FAELLE, kost1Korrektur, type Position, PV } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Der Kunde zieht die Korrektur von „LEHRE“ (−119,00 €) selbst ab und erledigt mit seiner Zahlung den Rest von Rechnung und
 * Korrektur, bevor sie verrechnet ist (#4268): Die 1.190,00 € sind ganz für „PV“, also 190,00 € Umsatzsteuer, auch nach allem, was folgt.
 */
describe.skipIf(!testDatabaseUrl)("Korrektur schon beim Bezahlen abgezogen, Umsatzsteuer je Kostenstelle (Postgres)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, verrechne, zahle, steuer, kennzahlen } = kost1Korrektur(u);
  const IST = FAELLE.filter((f) => f.versteuerung === "ist");
  const MIT_LEISTUNG_ODER_IST = FAELLE.filter((f) => f.leistung || f.versteuerung === "ist");
  const wenigerPv: Position[] = [{ ...PV, netto: -5_000 }];

  const bezahlt = {
    "auf einmal, danach verrechnet": async (id: string) => {
      const erste = await korrektur(id);
      await zahle(id, 119_000, "2026-09-12");
      await verrechne(id, erste, 11_900);
    },
    "in zwei Teilen, danach verrechnet": async (id: string) => {
      await zahle(id, 65_450, "2026-09-10");
      const erste = await korrektur(id);
      await zahle(id, 53_550, "2026-09-12");
      await verrechne(id, erste, 11_900);
    },
    "auf einmal, nie verrechnet": async (id: string) => {
      await korrektur(id);
      await zahle(id, 119_000, "2026-09-12");
    },
    // 654,50 € und 595,00 € bezahlt, 59,50 € erstattet: zusammen ebenfalls 1.190,00 €
    "nach halber Erstattung der Korrektur": async (id: string) => {
      await zahle(id, 65_450, "2026-09-10");
      await zahle(await korrektur(id), -5_950, "2026-09-11");
      await zahle(id, 59_500, "2026-09-12");
    },
  };
  const ABLAEUFE = IST.flatMap((fall) => (Object.keys(bezahlt) as (keyof typeof bezahlt)[]).map((wie) => ({ ...fall, wie })));

  // Die zweite Korrektur nimmt „PV“ 59,50 € zurück, davon ist die Hälfte erstattet: 190,00 € − 4,75 € = 185,25 €
  it.each(ABLAEUFE)(
    "$kontenrahmen/ist, Leistung $leistung, $wie: Die halbe Erstattung einer zweiten Korrektur lässt „LEHRE“ bei null",
    async ({ wie, ...fall }) => {
      await firma(fall);
      const id = await rechnung();
      await bezahlt[wie](id);
      expect((await steuer()).faellig).toEqual({ PV: 19_000 });
      const erstattung = await zahle(await korrektur(id, wenigerPv), -2_975, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 18_525 });
      expect(await kennzahlen()).toEqual({ PV: [97_500, 18_525], LEHRE: [0, 0], zusammen: [97_500, 18_525] });
      const [zeile] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${erstattung}`;
      await u.bank.reverseAllocation(actor, zeile!.id, "2026-10-04");
      expect((await steuer()).faellig).toEqual({ PV: 19_000 });
    },
    60_000,
  );

  // Von den 1.190,00 € ist die Hälfte erstattet: 95,00 €
  it.each(MIT_LEISTUNG_ODER_IST)(
    "$kontenrahmen/$versteuerung, Leistung $leistung: Verrechnung aufgehoben, storniert und zum Teil erstattet, „LEHRE“ bleibt bei null",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const erste = await korrektur(id);
      await zahle(id, 119_000, "2026-09-12");
      await u.invoices.reverseInvoiceSettlement(actor, await verrechne(id, erste, 11_900), "2026-10-08");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-10");
      await zahle(storno.id, -59_500, "2026-10-12");
      expect((await steuer()).faellig).toEqual({ PV: 9_500 });
      await zahle(storno.id, -59_500, "2026-10-13");
      expect(await steuer()).toEqual({ faellig: {}, nichtFaellig: {} });
    },
    60_000,
  );
});
