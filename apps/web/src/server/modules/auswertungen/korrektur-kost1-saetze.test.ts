import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { FAELLE, kost1Korrektur, LEHRE, minus, OHNE, type Position, PV } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Ist alles erledigt, hat jede Kostenstelle brutto ihr Entgelt bekommen, aber nicht jeder Satz geht für sich auf (#4268). Zu viel
 * Bezahltes behält zuerst, wem es zu diesem Satz schon zugefallen war. Eine Position ohne Kostenstelle zählt dabei wie eine Kostenstelle.
 */
describe.skipIf(!testDatabaseUrl)("Welche Kostenstelle nach einer Korrektur welchen Steuersatz trägt (Postgres)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, verrechne, zahle, steuer } = kost1Korrektur(u);
  const FORMEN = FAELLE.filter((f) => f.leistung && f.versteuerung === "ist").flatMap((fall) =>
    (["einzelunternehmen", "gmbh"] as const).map((rechtsform) => ({ ...fall, rechtsform })),
  );
  const alsFirma = async ({ rechtsform, ...fall }: (typeof FORMEN)[number]) => {
    await firma(fall);
    await u.sql`update company set rechtsform = ${rechtsform}, mehrere_betriebe = ${rechtsform !== "gmbh"}`;
  };
  const OHNE7: Position = { ...OHNE, satz: 700 };

  /*
   * 1.000,00 € „PV“ und 100,00 € „LEHRE“ zu 19 %, 100,00 € ohne Kostenstelle zu 7 % (1.416,00 €). Von 1.297,00 € sind 1.198,99 € zu 19 %
   * (191,44 €) und 98,01 € zu 7 % (6,41 €) bezahlt. „PV“ stehen 1.190,00 € zu, ohne Kostenstelle 107,00 €: Die 8,99 € zu 19 % (1,44 €)
   * füllen die 98,01 € auf.
   */
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: „LEHRE“ zurückgenommen, ohne Kostenstelle bleibt ihr Entgelt",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, LEHRE, OHNE7]);
      const erste = await korrektur(id);
      await zahle(id, 129_700, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 19_000, ohne: 785 });
      await verrechne(id, erste, 11_900);
      // 50,00 € „PV“ zurück: 9,50 €
      await zahle(await korrektur(id, [{ ...PV, netto: -5_000 }]), -5_950, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 18_050, ohne: 785 });
    },
    60_000,
  );

  // Bezahlt wie oben, 708,00 € und 589,00 €. Ohne die ersten bleiben 86,94 € und 2,91 €; von den 86,94 € hat „PV“ 1.190,00 / 1.198,99
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: Platzt danach die erste Zahlung, bleibt „LEHRE“ bei null",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, LEHRE, OHNE7]);
      const geplatzt = await zahle(id, 70_800, "2026-09-10");
      const erste = await korrektur(id);
      await zahle(id, 58_900, "2026-09-12");
      await verrechne(id, erste, 11_900);
      const [zeile] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${geplatzt}`;
      await u.bank.reverseAllocation(actor, zeile!.id, "2026-10-20");
      expect((await steuer()).faellig).toEqual({ PV: 8_629, ohne: 356 });
    },
    60_000,
  );

  // Dieselbe Rechnung, die Korrektur mindert „PV“ um 100,00 €, eine zweite um 50,00 €: „LEHRE“ behält 100,00 € × 19 %, „PV“ hat 850,00 € × 19 %
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: Nur „PV“ gemindert, „LEHRE“ und ohne Kostenstelle behalten ihr Entgelt",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, LEHRE, OHNE7]);
      await korrektur(id, [{ ...PV, netto: -10_000 }]);
      await zahle(id, 129_700, "2026-09-12");
      await zahle(await korrektur(id, [{ ...PV, netto: -5_000 }]), -5_950, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: 16_150, LEHRE: 1_900, ohne: 785 });
    },
    60_000,
  );

  /*
   * 1.000,00 € „PV“ zu 19 % und 500,00 € zu 7 % für „LEHRE“ oder ohne Kostenstelle (1.725,00 €). Die Korrektur stellt die Hälfte von „PV“ auf
   * 7 % um. In den 1.665,00 € stecken 1.148,61 € zu 19 % und 516,39 € zu 7 % (33,78 €). „PV“ behält davon 1.130,00 € zu 19 % (180,42 €), der
   * anderen fehlen zu 535,00 € noch 18,61 € (2,97 €).
   */
  it.each(FORMEN.flatMap((fall) => ([undefined, "LEHRE"] as const).map((andere) => ({ ...fall, andere }))))(
    "$kontenrahmen/ist, $rechtsform, andere Position: $andere: Stellt die Korrektur „PV“ auf 7 % um, behält „PV“ die bezahlten 19 %",
    async ({ andere, ...fall }) => {
      await alsFirma(fall);
      const id = await rechnung([PV, { satz: 700, netto: 50_000, kost1: andere }]);
      await korrektur(id, [
        { ...PV, netto: -50_000 },
        { ...PV, satz: 700, netto: 50_000 },
      ]);
      await zahle(id, 166_500, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 18_042, [andere ?? "ohne"]: 3_675 });
    },
    60_000,
  );

  /*
   * Dazu 500,00 € ohne Kostenstelle zu 0 % (2.225,00 €), wieder die Hälfte von „PV“ auf 7 %. In den 2.165,00 € stecken 1.157,91 € zu 19 %
   * (184,87 €), 520,57 € zu 7 % (34,06 €) und 486,52 € zu 0 %. „PV“ behält 1.130,00 € zu 19 % (180,42 €). Die 7 % sind ganz „LEHRE“, die 0 %
   * ganz ohne Kostenstelle; ihnen fehlen noch 14,43 € und 13,48 €, zu 19 % sind das 2,30 € und 2,15 €.
   */
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform, drei Steuersätze: Wer nur 0 % berechnet hat, bekommt nichts von den 7 %",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, { ...LEHRE, satz: 700, netto: 50_000 }, { ...OHNE, satz: 0, netto: 50_000 }]);
      await korrektur(id, [
        { ...PV, netto: -50_000 },
        { ...PV, satz: 700, netto: 50_000 },
      ]);
      await zahle(id, 216_500, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 18_042, LEHRE: 3_636, ohne: 215 });
    },
    60_000,
  );

  // 1.297,00 €, vor und nach der Umstellung bezahlt: 1.079,90 € zu 19 % (172,42 €) und 97,10 € zu 7 % (6,35 €). „PV“ stehen 1.070,00 € zu,
  // „LEHRE“ fehlen zu 107,00 € noch 9,90 € (1,58 €)
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: Wird „PV“ zwischen zwei Raten ganz umgestellt, bekommt „LEHRE“ nur den Rest",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, { ...LEHRE, satz: 700 }]);
      await zahle(id, 60_000, "2026-09-10");
      await korrektur(id, [minus(PV), { ...PV, satz: 700 }]);
      await zahle(id, 57_700, "2026-09-12");
      expect((await steuer()).faellig).toEqual({ PV: 17_084, LEHRE: 793 });
    },
    60_000,
  );

  /*
   * 1.000,00 € „PV“ zu 19 % und 500,00 € „LEHRE“ zu 7 %. „PV“ geht zurück, 535,00 € für „LEHRE“ sind bezahlt (58,92 € und 10,86 €). Dann geht
   * auch „LEHRE“ zurück, erstattet wird zu 19 % (85,42 €). Zusammen bleiben −26,50 € und 10,86 €, brutto null. Beides teilt sich wie die
   * Rechnung, 1.190 : 535, damit bei keiner Kostenstelle ein Entgelt stehen bleibt.
   */
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: Ist alles zurückgenommen und erstattet, teilt sich der Rest wie die Rechnung",
    async (fall) => {
      await alsFirma(fall);
      const lehre: Position = { ...LEHRE, satz: 700, netto: 50_000 };
      const id = await rechnung([PV, lehre]);
      const erste = await korrektur(id, [minus(PV)]);
      await zahle(id, 53_500, "2026-09-12");
      await korrektur(id, [minus(lehre)]);
      await zahle(erste, -53_500, "2026-10-03");
      expect((await steuer()).faellig).toEqual({ PV: -1_079, LEHRE: -485 });
    },
    60_000,
  );
});
