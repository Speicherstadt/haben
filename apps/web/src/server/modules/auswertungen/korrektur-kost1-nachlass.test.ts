import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { FAELLE, kost1Korrektur, LEHRE, minus, OHNE, type Position, PV } from "./test-kost1-korrektur.ts";
import { umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Ein Nachlass ohne Kostenstelle, in der Rechnung oder als Korrektur: Das Entgelt ohne Kostenstelle ist negativ. Der Kunde zieht eine
 * weitere Korrektur selbst ab und zahlt den Rest. Dann hat auch hier jede Kostenstelle brutto ihr Entgelt, und der Nachlass bleibt ohne (#4268).
 */
describe.skipIf(!testDatabaseUrl)("Nachlass ohne Kostenstelle, Umsatzsteuer je Kostenstelle (Postgres, #4268)", () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, verrechne, zahle, steuer } = kost1Korrektur(u);
  const FORMEN = FAELLE.filter((f) => f.leistung && f.versteuerung === "ist").flatMap((fall) =>
    (["einzelunternehmen", "gmbh"] as const).map((rechtsform) => ({ ...fall, rechtsform })),
  );
  const alsFirma = async ({ rechtsform, ...fall }: (typeof FORMEN)[number]) => {
    await firma(fall);
    if (rechtsform === "gmbh") await u.sql`update company set rechtsform = 'gmbh', mehrere_betriebe = false`;
  };

  /*
   * „PV“ 1.000,00 € zu 19 % und 1.000,00 € zu 7 %, „LEHRE“ 100,00 € zu 7 %, Nachlass 50,00 € zu 7 %: 2.313,50 €. Die Korrektur nimmt „PV“
   * 595,00 € zurück, bezahlt sind 1.718,50 €. Die Zahlung behält die Sätze der Rechnung, das sind 195,73 € Umsatzsteuer: „LEHRE“ hat 107,00 €
   * zu 7 % (7,00 €), der Nachlass −53,50 € (−3,50 €), der Rest ist „PV“.
   */
  const siebenPv: Position = { ...PV, satz: 700 };
  const siebenLehre: Position = { ...LEHRE, satz: 700 };
  const nachlass: Position = { netto: -5_000, satz: 700 };
  const mitNachlass = {
    "als Zeile der Rechnung": () => rechnung([PV, siebenPv, siebenLehre, nachlass]),
    "als verrechnete Korrektur": async () => {
      const id = await rechnung([PV, siebenPv, siebenLehre]);
      await verrechne(id, await korrektur(id, [nachlass]), 5_350);
      return id;
    },
  };
  const WEGE = FORMEN.flatMap((fall) => (Object.keys(mitNachlass) as (keyof typeof mitNachlass)[]).map((wie) => ({ ...fall, wie })));
  it.each(WEGE)(
    "$rechtsform, $kontenrahmen/ist, Nachlass $wie: „LEHRE“ behält ihre Umsatzsteuer, der Nachlass seine Minderung",
    async ({ wie, ...fall }) => {
      await alsFirma(fall);
      const id = await mitNachlass[wie]();
      await korrektur(id, [{ ...PV, netto: -50_000 }]);
      await zahle(id, 171_850, "2026-09-20");
      expect((await steuer()).faellig).toEqual({ PV: 19_223, LEHRE: 700, ohne: -350 });
    },
    60_000,
  );

  /*
   * „PV“ 1.190,00 € zu 19 %, „LEHRE“ 535,00 € zu 7 %, Nachlass 119,00 € zu 19 % verrechnet. „LEHRE“ gehen 53,50 € ab, bezahlt sind 1.552,50 €:
   * 1.035,33 € zu 19 % und 517,17 € zu 7 %. „LEHRE“ hat 481,50 € zu 7 % (31,50 €). Zu 19 % fehlen 35,67 € von 1.071,00 €, bei „PV“ und
   * Nachlass gleich viel; sie bekommen dafür den Rest zu 7 % (2,33 €): Der Nachlass hat −115,04 € (−18,37 €) und −3,96 € (−0,26 €).
   */
  it.each(FORMEN)(
    "$rechtsform, $kontenrahmen/ist: Der Nachlass mindert zuerst zu seinem Satz",
    async (fall) => {
      await alsFirma(fall);
      const id = await rechnung([PV, { ...siebenLehre, netto: 50_000 }]);
      await verrechne(id, await korrektur(id, [{ netto: -10_000, satz: 1900 }]), 11_900);
      await korrektur(id, [{ ...siebenLehre, netto: -5_000 }]);
      await zahle(id, 155_250, "2026-09-20");
      expect((await steuer()).faellig).toEqual({ PV: 18_627, LEHRE: 3_150, ohne: -1_863 });
    },
    60_000,
  );

  /*
   * „PV“ 1.190,00 € und „LEHRE“ 119,00 € zu 19 %, „LEHRE“ und ohne Kostenstelle je 107,00 € zu 7 %, Nachlass 59,50 € zu 19 %: 1.463,50 €. Die
   * 7 % sind ganz zurückgenommen, bezahlt sind 1.249,50 €: 1.066,79 € zu 19 % und 182,71 € zu 7 %. Davon behält „LEHRE“ ihre 91,36 €; die
   * anderen 91,35 € bekommt nicht der Nachlass, sondern wem noch etwas fehlt. „LEHRE“: 93,54 € zu 7 % und 25,46 € zu 19 % (6,12 € + 4,07 €),
   * Nachlass: −54,81 € zu 19 % und −4,69 € zu 7 % (−8,75 € − 0,31 €), der Rest ist „PV“.
   */
  it.each(FORMEN)(
    "$rechtsform, $kontenrahmen/ist: Der Nachlass bleibt bei seinem Satz, auch wenn ohne Kostenstelle schon etwas zu einem anderen bezahlt ist",
    async (fall) => {
      await alsFirma(fall);
      const siebenOhne: Position = { ...OHNE, satz: 700 };
      const id = await rechnung([PV, LEHRE, siebenLehre, siebenOhne, { netto: -5_000, satz: 1900 }]);
      await korrektur(id, [minus(siebenLehre), minus(siebenOhne)]);
      await zahle(id, 124_950, "2026-09-20");
      expect((await steuer()).faellig).toEqual({ PV: 18_115, LEHRE: 1_019, ohne: -906 });
    },
    60_000,
  );
});
