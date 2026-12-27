import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { FAELLE, kost1Korrektur, LEHRE, minus, type Position, PV, SIEBEN } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Zahlungen vor der Verrechnung behalten die Sätze und Kostenstellen der Rechnung (#4268). Ist mit ihnen alles erledigt, hat jede
 * Kostenstelle brutto genau bekommen, was ihr nach den Korrekturen zusteht, auch wenn die Sätze für sich nicht aufgehen. Das bleibt so,
 * wenn danach erstattet wird, storniert wird oder eine Zahlung platzt.
 */
describe.skipIf(!testDatabaseUrl)("Bezahltes nach einer Korrektur neu verteilt, Umsatzsteuer je Kostenstelle (Postgres)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, verrechne, zahle, steuer } = kost1Korrektur(u);
  const IST = FAELLE.filter((f) => f.leistung && f.versteuerung === "ist");
  const platzt = async (transactionId: string) => {
    const [zeile] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await u.bank.reverseAllocation(actor, zeile!.id, "2026-10-20");
  };

  /*
   * 1.000,00 € „PV“ und 100,00 € „LEHRE“ zu 19 %, 1.000,00 € „PV“ zu 7 % (2.379,00 €, 279,00 € Umsatzsteuer). Die Korrektur nimmt 900,00 €
   * „PV“ zu 19 % zurück. Die 1.308,00 € enthalten 153,40 €, „LEHRE“ ist mit 119,00 € ganz bezahlt: 100,00 € × 19 % = 19,00 €.
   */
  it.each(IST)(
    "$kontenrahmen/ist: Mindert die Korrektur nur „PV“, trägt „LEHRE“ genau die Umsatzsteuer auf ihr Entgelt",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, { ...SIEBEN, netto: 100_000 }]);
      await korrektur(id, [{ ...PV, netto: -90_000 }]);
      await zahle(id, 130_800, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 13_440, LEHRE: 1_900 });
    },
    60_000,
  );

  // 1.416,00 € mit 216,00 €. Die Korrektur nimmt „LEHRE“ zurück und stellt 100,00 € „PV“ auf 7 % um (−131,00 €). In den 1.285,00 € stecken
  // 196,02 €, alles „PV“, davon gehen zweimal 4,75 € ab
  it.each(IST)(
    "$kontenrahmen/ist: „LEHRE“ ganz zurückgenommen, zugleich wächst „PV“ zu 7 %",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, SIEBEN]);
      const erste = await korrektur(id, [minus(LEHRE), { ...PV, netto: -10_000 }, SIEBEN]);
      await zahle(id, 128_500, "2026-09-12");
      await verrechne(id, erste, 13_100);
      const zweite = await korrektur(id, [{ ...PV, netto: -5_000 }]);
      await zahle(zweite, -2_975, "2026-10-03");
      await zahle(zweite, -2_975, "2026-10-04");
      expect((await steuer()).faellig).toEqual({ PV: 18_652 });
    },
    60_000,
  );

  // 1.416,00 € mit „LEHRE“ zu 19 % (abgezogen) und zu 7 %. In den 1.297,00 € stecken für „LEHRE“ 107,00 €, davon 98,01 € zu 7 % (6,41 €) und
  // 8,99 € zu 19 % (1,44 €). Die Erstattung für „PV“ nimmt ihr davon nichts
  it.each(IST)(
    "$kontenrahmen/ist: Die letzte Erstattung zu einem ganz zurückgenommenen Satz geht nur von „PV“ ab",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, { ...LEHRE, satz: 700 }]);
      await korrektur(id);
      await zahle(id, 129_700, "2026-09-12");
      const { LEHRE: vorher } = (await steuer()).faellig;
      expect(vorher).toBe(785);
      await zahle(await korrektur(id, [minus(PV)]), -119_000, "2026-10-03");
      expect((await steuer()).faellig.LEHRE).toBe(vorher);
    },
    60_000,
  );

  /*
   * „LEHRE“ zieht der Kunde ab, die 119,00 € für „PV“ bekommt er erstattet. Danach fällt die ganze Zahlung weg, durch Storno samt
   * Erstattung oder weil sie platzt: Übrig ist nur die Erstattung für „PV“, −100,00 € × 19 %.
   */
  const SAETZE = IST.flatMap((fall) =>
    [
      { was: "ein Steuersatz", positionen: [PV, LEHRE], betrag: 119_000 },
      { was: "zwei Steuersätze", positionen: [PV, LEHRE, SIEBEN], betrag: 129_700 },
    ].flatMap((r) => ["Storno und volle Erstattung", "geplatzte Zahlung"].map((danach) => ({ ...fall, ...r, danach }))),
  );
  it.each(SAETZE)(
    "$kontenrahmen/ist, $was, $danach: Es bleibt nur die Erstattung für „PV“",
    async ({ was: _, positionen, betrag, danach, ...fall }) => {
      await firma(fall);
      const id = await rechnung(positionen);
      await korrektur(id);
      const zweite = await korrektur(id, [{ ...PV, netto: -10_000 }]);
      const zahlung = await zahle(id, betrag, "2026-09-12");
      await zahle(zweite, -11_900, "2026-10-03");
      if (danach === "geplatzte Zahlung") await platzt(zahlung);
      else await zahle((await u.invoices.cancelInvoice(actor, id, "2026-10-10")).id, -betrag, "2026-10-12");
      expect((await steuer()).faellig).toEqual({ PV: -1_900 });
    },
    60_000,
  );

  /*
   * 654,50 € bezahlt (95,00 € und 9,50 €), „LEHRE“ zurückgenommen, die nächste Zahlung gleicht aus: alles „PV“. Platzt danach die erste
   * Zahlung, bleibt die Umsatzsteuer der zweiten: aus 238,00 € 38,00 €, aus 535,50 € 85,50 €. Kommt das Geld noch einmal, stimmt wieder alles.
   */
  const RATEN = IST.flatMap((fall) => [
    { ...fall, verrechnet: true, zweite: 23_800, bleibt: 3_800, wieder: 14_250 },
    { ...fall, verrechnet: true, zweite: 53_550, bleibt: 8_550, wieder: 19_000 },
    { ...fall, verrechnet: false, zweite: 53_550, bleibt: 8_550, wieder: 19_000 },
  ]);
  it.each(RATEN)(
    "$kontenrahmen/ist, verrechnet $verrechnet, zweite Zahlung $zweite: Platzt die erste, bleibt „LEHRE“ bei null",
    async ({ verrechnet, zweite, bleibt, wieder, ...fall }) => {
      await firma(fall);
      const id = await rechnung();
      const erste = await zahle(id, 65_450, "2026-09-10");
      const gutschrift = await korrektur(id);
      if (verrechnet) await verrechne(id, gutschrift, 11_900);
      await zahle(id, zweite, "2026-10-01");
      await platzt(erste);
      expect((await steuer()).faellig).toEqual({ PV: bleibt });
      await zahle(id, 65_450, "2026-10-25");
      expect((await steuer()).faellig).toEqual({ PV: wieder });
    },
    60_000,
  );

  // 1.297,00 € schon vor der Korrektur bezahlt: 197,85 € Umsatzsteuer, mit der Korrektur ist alles erledigt. Eine zweite nimmt 9,50 € zurück
  it.each(IST.flatMap((fall) => [true, false].map((verrechnet) => ({ ...fall, verrechnet }))))(
    "$kontenrahmen/ist, zwei Steuersätze, verrechnet $verrechnet: Macht erst die Korrektur alles erledigt, gleicht die nächste Buchung aus",
    async ({ verrechnet, ...fall }) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, SIEBEN]);
      await zahle(id, 129_700, "2026-09-10");
      const erste = await korrektur(id);
      if (verrechnet) await verrechne(id, erste, 11_900);
      const zweite = await korrektur(id, [{ ...PV, netto: -5_000 }]);
      await zahle(zweite, -2_975, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 19_310 });
      await zahle(zweite, -2_975, "2026-10-04");
      expect((await steuer()).faellig).toEqual({ PV: 18_835 });
    },
    60_000,
  );

  /*
   * 1.000,00 € „PV“ zu 19 % und 500,00 € „LEHRE“ zu 7 % (1.725,00 €), 1.449,00 € bezahlt: 999,60 € und 449,40 €. „PV“ geht ganz zurück, von
   * „LEHRE“ bleiben 374,50 €. Erstattet werden 1.074,50 € für „PV“, mehr als zu 19 % da ist, zu 7 % bleiben 74,90 € zu viel. Beides ist
   * „LEHRE“, zusammen genau ihr Entgelt: 29,40 € − 11,96 €.
   */
  it.each(IST)(
    "$kontenrahmen/ist: Ist ein Satz zu viel und der andere zu viel erstattet, trägt beides, wer noch Entgelt hat",
    async (fall) => {
      await firma(fall);
      const lehre: Position = { ...LEHRE, satz: 700, netto: 50_000 };
      const id = await rechnung([PV, lehre]);
      await zahle(id, 144_900, "2026-09-10");
      const erste = await korrektur(id, [minus(PV)]);
      await korrektur(id, [{ ...lehre, netto: -15_000 }]);
      await zahle(erste, -107_450, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ LEHRE: 1_744 });
    },
    60_000,
  );

  // Die Erstattung für „PV“ macht alles erledigt und verteilt neu. War sie falsch zugeordnet, gilt wieder der Stand davor
  it.each(IST)(
    "$kontenrahmen/ist: Wird die ausgleichende Erstattung aufgehoben, steht alles wie zuvor",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      await korrektur(id);
      const zweite: Position[] = [{ ...PV, netto: -10_000 }];
      const gutschrift = await korrektur(id, zweite);
      await zahle(id, 119_000, "2026-09-12");
      const { faellig: davor } = await steuer();
      const erstattung = await zahle(gutschrift, -11_900, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 17_100 });
      await platzt(erstattung);
      expect((await steuer()).faellig).toEqual(davor);
    },
    60_000,
  );
});
