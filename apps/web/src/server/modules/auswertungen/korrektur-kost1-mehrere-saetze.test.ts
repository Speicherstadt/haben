import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { paarweise } from "../../test-kombinationen.ts";
import { FAELLE, kost1Korrektur, type Position } from "./test-kost1-korrektur.ts";
import { umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Steuer je Kostenstelle bei zwei und drei Steuersätzen (#4268). Zieht der Kunde die Korrektur ab, zählt schon vor der
 * Verrechnung der verbleibende Mix (#3962). Bei einem neuen Steuersatz bleibt es bis zur Verrechnung beim alten Mix.
 */
describe.skipIf(!testDatabaseUrl)("Rechnung mit mehreren Steuersätzen, Umsatzsteuer je Kostenstelle nach einer Korrektur (Postgres)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, zahle, verrechne, steuer } = kost1Korrektur(u);
  const pos = (kost1: Position["kost1"], satz: Position["satz"], netto: number): Position => ({ kost1, satz, netto });
  const FORMEN = FAELLE.filter((f) => f.leistung && f.versteuerung === "ist").flatMap((fall) =>
    (["einzelunternehmen", "gmbh"] as const).map((rechtsform) => ({ ...fall, rechtsform })),
  );
  const alsFirma = async ({ rechtsform, ...fall }: (typeof FORMEN)[number]) => {
    await firma(fall);
    await u.sql`update company set rechtsform = ${rechtsform}, mehrere_betriebe = ${rechtsform !== "gmbh"}`;
  };

  const ABLAEUFE = [
    // „PV“ bleibt nur die Hälfte der 7 %. „LEHRE“ behält die andere Hälfte und die 19 %.
    {
      was: "„PV“ zu 19 % und „LEHRE“ zu 0 % zurück",
      zeilen: [pos("PV", 1900, 100_000), pos("LEHRE", 1900, 100_000), pos("PV", 700, 50_000), pos("LEHRE", 700, 50_000), pos("LEHRE", 0, 100_000)],
      zurueck: [[pos("PV", 1900, -100_000), pos("LEHRE", 0, -100_000)]],
      zahlt: 226_000,
      je: { PV: 3_500, LEHRE: 22_500 },
    },
    // Zu 19 % bleiben je 500,00 €, die Position zu 7 % entfällt.
    {
      was: "„PV“ zu 0 % und „LEHRE“ zu 7 % zurück",
      zeilen: [pos("PV", 1900, 50_000), pos("LEHRE", 1900, 50_000), pos("LEHRE", 700, 100_000), pos("PV", 0, 100_000), pos("LEHRE", 0, 100_000)],
      zurueck: [[pos("LEHRE", 700, -100_000), pos("PV", 0, -100_000)]],
      zahlt: 219_000,
      je: { PV: 9_500, LEHRE: 9_500 },
    },
    // Die Positionen zu 0 % entfallen. „PV“ trägt 190,00 € und 70,00 €, „LEHRE“ 190,00 € und ohne Kostenstelle bleiben 70,00 €.
    {
      was: "0 % entfällt bei beiden Kostenstellen",
      zeilen: [
        pos("PV", 1900, 100_000),
        pos("LEHRE", 1900, 100_000),
        pos("PV", 700, 100_000),
        pos(undefined, 700, 100_000),
        pos("PV", 0, 50_000),
        pos("LEHRE", 0, 50_000),
      ],
      zurueck: [[pos("PV", 0, -50_000), pos("LEHRE", 0, -50_000)]],
      zahlt: 452_000,
      je: { PV: 26_000, LEHRE: 19_000, ohne: 7_000 },
    },
    // Alles ist zu 19 % bezahlt. „PV“ stehen 1.070,00 € zu (170,84 €), ohne Kostenstelle 238,00 € − 53,50 € = 184,50 € (29,46 €)
    {
      was: "„PV“ auf 7 % umgestellt, dazu ein Nachlass zu 7 % ohne Kostenstelle",
      zeilen: [pos("PV", 1900, 100_000), pos(undefined, 1900, 20_000)],
      zurueck: [[pos("PV", 1900, -100_000), pos("PV", 700, 100_000), pos(undefined, 700, -5_000)]],
      zahlt: 125_450,
      je: { PV: 17_084, ohne: 2_946 },
    },
    // 837,62 € zu 19 %, 703,88 € zu 0 %. „LEHRE“ fehlen zu 0 % 296,12 € (47,28 €), „PV“ stehen 595,00 € − 53,50 € = 541,50 € zu (86,46 €)
    {
      was: "Nachlass bei „PV“ zu 7 %, zu denen die Rechnung nichts hat",
      zeilen: [pos("PV", 1900, 100_000), pos("LEHRE", 0, 100_000)],
      zurueck: [[pos("PV", 1900, -50_000), pos("PV", 700, -5_000)]],
      zahlt: 154_150,
      je: { PV: 8_646, LEHRE: 4_728 },
    },
    // Ohne Kostenstelle gibt es nur den Nachlass: Seine 53,50 € stehen zu den 19 %, zu denen gezahlt ist (−8,54 €), „PV“ behält 1.190,00 €
    {
      was: "nur der Nachlass ohne Kostenstelle, zu 7 %",
      zeilen: [pos("PV", 1900, 100_000)],
      zurueck: [[pos(undefined, 700, -5_000)]],
      zahlt: 113_650,
      je: { PV: 19_000, ohne: -854 },
    },
  ];
  it.each(paarweise(FORMEN.flatMap((fall) => ABLAEUFE.map((ablauf) => ({ ...fall, ...ablauf })))))(
    "$kontenrahmen/ist, $rechtsform: $was",
    async ({ was: _, zeilen, zurueck, zahlt, je, ...fall }) => {
      await alsFirma(fall);
      const id = await rechnung(zeilen);
      for (const positionen of zurueck) await korrektur(id, positionen);
      await zahle(id, zahlt, "2026-09-20");
      expect((await steuer()).faellig).toEqual(je);
    },
    60_000,
  );

  /*
   * „LEHRE“ nimmt 1.500,00 € zu 0 % zurück. „PV“ behält 190,00 € und 70,00 €, „LEHRE“ 190,00 €.
   * Von den 200,00 € ohne Kostenstelle werden 20,00 € netto zu 7 % erstattet. Die Steuer sinkt von 14,00 € auf 12,60 €.
   */
  it.each(FORMEN)(
    "$kontenrahmen/ist, $rechtsform: Eine zweite Korrektur ohne Kostenstelle verschiebt nichts zwischen „PV“ und „LEHRE“",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([
        pos("PV", 1900, 100_000),
        pos("PV", 700, 100_000),
        pos("LEHRE", 1900, 100_000),
        pos("LEHRE", 0, 150_000),
        pos(undefined, 700, 20_000),
      ]);
      await korrektur(id, [pos("LEHRE", 0, -150_000)]);
      await zahle(id, 366_400, "2026-09-20");
      expect((await steuer()).faellig).toEqual({ PV: 26_000, LEHRE: 19_000, ohne: 1_400 });
      await zahle(await korrektur(id, [pos(undefined, 700, -2_000)]), -2_140, "2026-09-25");
      expect((await steuer()).faellig).toEqual({ PV: 26_000, LEHRE: 19_000, ohne: 1_260 });
    },
    60_000,
  );

  /*
   * Eine Korrektur stellt eine Position auf einen anderen Satz um, der Kunde zieht das selbst ab. Eine zweite nimmt davon zum neuen Satz etwas
   * zurück und wird erstattet. Danach hat jede Kostenstelle brutto schon ihr Entgelt: Die andere behält ihre Umsatzsteuer.
   */
  const UMGESTELLT = [
    // Je 1.000,00 € zu 7 %. Die Erstattung von 535,00 € nimmt bei „PV“ 35,00 € zurück.
    {
      was: "„PV“ auf 7 % umgestellt, davon die Hälfte zurück",
      zeilen: [pos("PV", 1900, 100_000), pos("LEHRE", 700, 100_000)],
      erste: [pos("PV", 1900, -100_000), pos("PV", 700, 100_000)],
      abzug: 12_000,
      zahlt: 214_000,
      davor: { PV: 7_000, LEHRE: 7_000 },
      zweite: [pos("PV", 700, -50_000)],
      erstattet: 53_500,
      danach: { PV: 3_500, LEHRE: 7_000 },
    },
    // 1.725,61 € zu 19 %, 1.034,39 € zu 7 %. „LEHRE“ hat 535,61 € zu 19 % und die 7 % (85,52 € + 67,67 €), auch nach −500,00 € zu 0 %
    {
      was: "eine von zwei Positionen „LEHRE“ auf 0 % umgestellt, danach ganz zurück",
      zeilen: [pos("PV", 1900, 100_000), pos("LEHRE", 700, 100_000), pos("LEHRE", 1900, 50_000)],
      erste: [pos("LEHRE", 1900, -50_000), pos("LEHRE", 0, 50_000)],
      abzug: 9_500,
      zahlt: 276_000,
      davor: { PV: 19_000, LEHRE: 15_319 },
      zweite: [pos("LEHRE", 0, -50_000)],
      erstattet: 50_000,
      danach: { PV: 19_000, LEHRE: 15_319 },
    },
  ];
  it.each(paarweise(FORMEN.flatMap((fall) => UMGESTELLT.flatMap((ablauf) => [true, false].map((verrechnet) => ({ ...fall, ...ablauf, verrechnet }))))))(
    "$kontenrahmen/ist, $rechtsform, verrechnet $verrechnet: $was",
    async ({ was: _, zeilen, erste, abzug, zahlt, davor, zweite, erstattet, danach, verrechnet, ...fall }) => {
      await alsFirma(fall);
      const id = await rechnung(zeilen);
      const umgestellt = await korrektur(id, erste);
      await zahle(id, zahlt, "2026-09-20");
      if (verrechnet) await verrechne(id, umgestellt, abzug, "2026-09-21");
      expect((await steuer()).faellig).toEqual(davor);
      await zahle(await korrektur(id, zweite), -erstattet, "2026-09-25");
      expect((await steuer()).faellig).toEqual(danach);
    },
    60_000,
  );
});
