import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { nachts, paarweise } from "../../test-kombinationen.ts";
import { FAELLE, kost1Korrektur, LEHRE, minus, type Position, PV, SIEBEN } from "./test-kost1-korrektur.ts";
import { actor, umgebung, umsatz } from "./test-korrektur-ausbuchung.ts";

/*
 * Wenn alles bezahlt ist, trägt jede Kostenstelle die Umsatzsteuer auf ihr verbleibendes Entgelt (#4268).
 * Vor der Korrektur gebuchte Zahlungen können noch andere Steuersätze tragen. Danach zählt bis zum Rest die Korrektur
 * schon vor ihrer Verrechnung (#3962). Beides wirkt bei Erstattung, Storno und geplatzter Zahlung weiter.
 */
describe.skipIf(!testDatabaseUrl)("Bezahltes nach einer Korrektur neu verteilt, Umsatzsteuer je Kostenstelle (Postgres)", () => {
  const u = umgebung();
  const { firma, beleg, rechnung, korrektur, verrechne, zahle, steuer } = kost1Korrektur(u);
  const IST = FAELLE.filter((f) => f.leistung && f.versteuerung === "ist");
  const platzt = async (transactionId: string) => {
    const [zeile] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
    await u.bank.reverseAllocation(actor, zeile!.id, "2026-10-20");
  };

  /*
   * 1.000,00 € „PV“ und 100,00 € „LEHRE“ zu 19 %, 1.000,00 € „PV“ zu 7 % (2.379,00 €, 279,00 € Umsatzsteuer). Die Korrektur nimmt 900,00 €
   * „PV“ zu 19 % zurück. Von 108,00 € Steuer sind 19,00 € und 70,00 € für „PV“ und 19,00 € für „LEHRE“.
   */
  nachts.each(IST)(
    "$kontenrahmen/ist: Mindert die Korrektur nur „PV“, trägt „LEHRE“ genau die Umsatzsteuer auf ihr Entgelt",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, { ...SIEBEN, netto: 100_000 }]);
      await korrektur(id, [{ ...PV, netto: -90_000 }]);
      await zahle(id, 130_800, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 8_900, LEHRE: 1_900 });
    },
    60_000,
  );

  // 1.416,00 € mit 216,00 €. Die Korrektur nimmt „LEHRE“ zurück und stellt 100,00 € „PV“ auf 7 % um (−131,00 €). Es bleiben 900,00 €
  // zu 19 % und 200,00 € zu 7 %, alles „PV“. Von den 185,00 € Steuer gehen zweimal 4,75 € ab.
  nachts.each(IST)(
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
      expect((await steuer()).faellig).toEqual({ PV: 17_550 });
    },
    60_000,
  );

  // 1.416,00 € mit „LEHRE“ zu 19 % (abgezogen) und zu 7 %. „LEHRE“ bleiben 100,00 € zu 7 %.
  // Die Erstattung für „PV“ nimmt ihr davon nichts.
  nachts.each(IST)(
    "$kontenrahmen/ist: Die letzte Erstattung zu einem ganz zurückgenommenen Satz geht nur von „PV“ ab",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, { ...LEHRE, satz: 700 }]);
      await korrektur(id);
      await zahle(id, 129_700, "2026-09-12");
      const { LEHRE: vorher } = (await steuer()).faellig;
      expect(vorher).toBe(700);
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
  nachts.each(paarweise(SAETZE))(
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
  nachts.each(paarweise(RATEN))(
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
  nachts.each(IST.flatMap((fall) => [true, false].map((verrechnet) => ({ ...fall, verrechnet }))))(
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
  nachts.each(IST)(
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
  nachts.each(IST)(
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

  const wenigerPv: Position[] = [{ ...PV, netto: -5_000 }];
  const skonto = (id: string, amount: number, date: string) => u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date, amount });
  const hebeSkontoAuf = async (id: string) => {
    const [zeile] = await u.sql<{ id: string }[]>`select id from write_offs where invoice_id = ${id}`;
    await u.bank.reverseWriteOff(actor, zeile!.id, "2026-10-21");
  };

  // „LEHRE“ abgezogen, ein Cent fehlt: 1.189,99 € mit 190,00 €, davon gehen 4,75 € ab
  nachts.each(IST)(
    "$kontenrahmen/ist: Fehlt an der letzten Zahlung ein Cent, bleibt „LEHRE“ auch danach bei null",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      await korrektur(id);
      await zahle(id, 118_999, "2026-09-12");
      await zahle(await korrektur(id, wenigerPv), -2_975, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 18_525 });
    },
    60_000,
  );

  // Nach 27,00 € Skonto bleiben 197,00 € × 1.270 / 1.297 = 192,90 € Umsatzsteuer für „PV“. Davon gehen 4,75 € ab.
  nachts.each(IST)(
    "$kontenrahmen/ist, zwei Steuersätze: Auch nach Abzug von Korrektur und Skonto ist alles erledigt",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, SIEBEN]);
      await korrektur(id);
      await skonto(id, 2_700, "2026-09-11");
      await zahle(id, 127_000, "2026-09-12");
      await zahle(await korrektur(id, wenigerPv), -2_975, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 18_815 });
    },
    60_000,
  );

  /*
   * 708,00 € und 562,00 € bezahlt, dann 27,00 € Skonto: „LEHRE“ hat nichts mehr zu bekommen. Die erste Zahlung platzt, das Skonto fällt weg.
   * Die zweite Zahlung trägt die Differenz der Steuer auf 1.270,00 € und auf 708,00 € (192,90 € − 107,54 €). Von den 85,36 €
   * gehen 3,03 € auf den ermäßigten Satz. Bei der EÜR bleibt „LEHRE“ ihr gebuchter Anteil von 1/11 der 82,33 €.
   * Bei Bilanzierung verteilt das Skonto neu. Mit weiteren 735,00 € ist alles bezahlt, die 197,00 € trägt „PV“.
   */
  it.each(
    IST.flatMap((fall) => [
      { ...fall, rechtsform: "einzelunternehmen", faellig: { PV: 7_788, LEHRE: 748 } },
      { ...fall, rechtsform: "gmbh", faellig: { PV: 8_536 } },
    ]),
  )(
    "$kontenrahmen/ist, $rechtsform, zwei Steuersätze: Ein aufgehobenes Skonto nimmt nur sich selbst zurück",
    async ({ rechtsform, faellig, ...fall }) => {
      await firma(fall);
      await u.sql`update company set rechtsform = ${rechtsform}`;
      const id = await rechnung([PV, LEHRE, SIEBEN]);
      await korrektur(id);
      const erste = await zahle(id, 70_800, "2026-09-10");
      await zahle(id, 56_200, "2026-09-12");
      await skonto(id, 2_700, "2026-09-13");
      await platzt(erste);
      await hebeSkontoAuf(id);
      expect((await steuer()).faellig).toEqual(faellig);
      await zahle(id, 73_500, "2026-10-22");
      expect((await steuer()).faellig).toEqual({ PV: 19_700 });
    },
    60_000,
  );

  // 130,90 € Skonto nach allen Erlösen, dann ist „LEHRE“ verrechnet. Ohne das Skonto sind die 595,00 € ganz für „PV“
  nachts.each(IST)(
    "$kontenrahmen/ist: Ein aufgehobenes Skonto zählt bei der nächsten Zahlung nicht mehr mit",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      await skonto(id, 13_090, "2026-09-05");
      await verrechne(id, await korrektur(id), 11_900);
      await hebeSkontoAuf(id);
      await zahle(id, 59_500, "2026-10-22");
      expect((await steuer()).faellig).toEqual({ PV: 9_500 });
    },
    60_000,
  );

  // 708,00 € bezahlt, 119,00 € für „LEHRE“ erstattet, der Rest mit 10,00 € Skonto. Fällt der weg, gilt wieder der Stand davor
  it.each(IST)(
    "$kontenrahmen/ist, zwei Steuersätze: Zahlung samt Skonto aufgehoben, davor bleibt es verteilt, wie es war",
    async (fall) => {
      await firma(fall);
      const id = await rechnung([PV, LEHRE, SIEBEN]);
      await zahle(id, 70_800, "2026-09-10");
      await zahle(await korrektur(id), -11_900, "2026-10-03");
      const { faellig: davor } = await steuer();
      expect(davor).toEqual({ PV: 9_850, LEHRE: -950 });
      const { allocateWithRest } = await import("../bank/allocation-rest.ts");
      const transactionId = await umsatz(u, 69_800, "2026-10-05");
      await allocateWithRest(actor, { transactionId, offen: 69_800, target: { kind: "invoice", invoiceId: id }, rest: "skonto" });
      expect((await steuer()).faellig.LEHRE).toBeUndefined();
      await platzt(transactionId);
      expect((await steuer()).faellig).toEqual(davor);
    },
    60_000,
  );

  /*
   * Je 50,00 € von „PV“ und „LEHRE“ kommen auf 7 %, die von „LEHRE“ werden dann erstattet (53,50 €): Ihr bleibt nichts. Die zweite Zahlung
   * macht alles erledigt, auch die 3,50 € zu 7 % trägt nun „PV“. Dabei bleibt es, wenn die erste platzt: 583,00 € zu 19 % sind 93,08 €,
   * davon gehen 3,50 € ab
   */
  it.each(IST)(
    "$kontenrahmen/ist: Platzt die erste Zahlung, bleibt auch die Erstattung zum neuen Satz bei „PV“",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const erste = await zahle(id, 65_450, "2026-09-10");
      const halb: Pick<Position, "satz" | "netto"> = { satz: 700, netto: 5_000 };
      await korrektur(id, [minus(LEHRE), { ...LEHRE, ...halb }]);
      await korrektur(id, [
        { ...PV, netto: -5_000 },
        { ...PV, ...halb },
      ]);
      await zahle(await korrektur(id, [{ ...LEHRE, ...halb, netto: -5_000 }]), -5_350, "2026-10-03");
      await zahle(id, 58_300, "2026-10-05");
      await platzt(erste);
      expect((await steuer()).faellig).toEqual({ PV: 8_958 });
    },
    60_000,
  );

  // „LEHRE“ auf 7 % umgestellt, bezahlt, dann zu 7 % erstattet. Platzt die einzige Zahlung, ist nichts mehr umverteilt: −100,00 € × 7 %
  nachts.each(IST)(
    "$kontenrahmen/ist: Platzt die ganze Zahlung, bleibt die Erstattung zum neuen Satz bei „LEHRE“",
    async (fall) => {
      await firma(fall);
      const id = await rechnung();
      const sieben: Position = { ...LEHRE, satz: 700 };
      await korrektur(id, [minus(LEHRE), sieben]);
      const zahlung = await zahle(id, 129_700, "2026-09-12");
      await zahle(await korrektur(id, [minus(sieben)]), -10_700, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 20_008 });
      await platzt(zahlung);
      expect((await steuer()).faellig).toEqual({ LEHRE: -700 });
    },
    60_000,
  );

  // 595,00 € auf die ersetzte Rechnung, 300,00 € auf den Ersatz: zusammen 895,00 € × 19 / 119, nach der Verrechnung alles „PV“
  it.each(IST)(
    "$kontenrahmen/ist: Eine Zahlung auf die Ersatzrechnung gleicht auch die auf die ersetzte aus",
    async (fall) => {
      await firma(fall);
      const ersetzt = await rechnung();
      await zahle(ersetzt, 59_500, "2026-09-05");
      await u.invoices.cancelInvoice(actor, ersetzt, "2026-09-06");
      const id = await beleg([PV, LEHRE], "2026-09-07", undefined, { replacesInvoiceId: ersetzt });
      await verrechne(id, await korrektur(id), 11_900);
      await zahle(id, 30_000, "2026-10-05");
      expect((await steuer()).faellig).toEqual({ PV: 14_290 });
    },
    60_000,
  );
});
