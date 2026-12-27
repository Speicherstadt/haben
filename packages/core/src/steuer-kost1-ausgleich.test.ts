import { describe, expect, it } from "vitest";
import type { BasisPoints } from "./money.ts";
import { type Kost1Betrag, type Kost1JeSatz, kost1Anteile, nachKost1 } from "./steuer-kost1.ts";
import { kost1Ausgleich } from "./steuer-kost1-ausgleich.ts";

const SAETZE: readonly BasisPoints[] = [1900, 700, 0];
const KOST1 = ["PV", "LEHRE", null] as const;

/** Bruttobeträge je Satz und KOST1 als Stand; `ohne` ist die Gruppe ohne Kostenstelle */
const stand = (brutto: Readonly<Record<number, Readonly<Record<string, number>>>>): Kost1JeSatz =>
  new Map(
    SAETZE.filter((rate) => brutto[rate]).map((rate) => [
      rate,
      Object.entries(brutto[rate]!).map(([kost1, betrag]) => {
        const tax = Math.round((betrag * rate) / (10_000 + rate));
        return { kost1: kost1 === "ohne" ? null : kost1, base: betrag - tax, tax };
      }),
    ]),
  );
const brutto = (von: Kost1JeSatz) =>
  Object.fromEntries([...von].map(([rate, teile]) => [rate, Object.fromEntries(teile.map(({ kost1, base, tax }) => [kost1 ?? "ohne", base + tax]))]));
const jeKost1 = (von: Kost1JeSatz, kost1: string | null) =>
  [...von.values()].flat().reduce((summe, teil) => summe + (teil.kost1 === kost1 ? teil.base + teil.tax : 0), 0);
const zu = (von: Kost1JeSatz, rate: BasisPoints, kost1: string | null) =>
  (von.get(rate) ?? []).reduce((summe, teil) => summe + (teil.kost1 === kost1 ? teil.base + teil.tax : 0), 0);

describe("kost1Ausgleich (#4268)", () => {
  it("bleibt leer, solange nicht alles erledigt ist", () => {
    expect(kost1Ausgleich(stand({ 1900: { PV: 11_899 } }), stand({ 1900: { PV: 11_900 } }), stand({ 1900: { PV: 11_900 } })).size).toBe(0);
  });

  it("gibt zu viel Bezahltes, wem es schon zugefallen war, und den Rest, wem zu einem anderen Satz etwas fehlt", () => {
    const entgelt = stand({ 1900: { PV: 119_000 }, 0: { LEHRE: 100_000 } });
    const bezahlt = stand({ 1900: { PV: 79_942 }, 700: { PV: 71_880 }, 0: { LEHRE: 67_178 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({
      1900: { PV: 79_942 },
      700: { PV: 39_058, LEHRE: 32_822 },
      0: { LEHRE: 67_178 },
    });
  });

  it("lässt einem Nachlass seinen Satz, auch wenn seiner Kostenstelle zu einem anderen etwas fehlt", () => {
    const entgelt = stand({ 1900: { ohne: 119_000, PV: -35_700 }, 0: { PV: 100_000 } });
    const bezahlt = stand({ 1900: { ohne: 112_437, PV: -33_731 }, 700: { PV: 10_110 }, 0: { PV: 94_484 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({
      1900: { ohne: 114_406, PV: -35_700 },
      700: { ohne: 4_594, PV: 5_516 },
      0: { PV: 94_484 },
    });
  });

  it("teilt nach der Rechnung, wenn kein Entgelt bleibt", () => {
    const rechnung = stand({ 1900: { PV: 30_000, LEHRE: 10_000 } });
    const ergebnis = kost1Ausgleich(stand({ 1900: { PV: 4_000 }, 700: { PV: -4_000 } }), new Map(), rechnung);
    expect(brutto(ergebnis)).toEqual({ 1900: { PV: 3_000, LEHRE: 1_000 }, 700: { PV: -3_000, LEHRE: -1_000 } });
  });

  it("lässt zuerst abgeben, wem zu einem anderen Satz schon mehr zugefallen ist", () => {
    const entgelt = stand({ 700: { PV: 10_000, LEHRE: 10_000 } });
    const bezahlt = stand({ 1900: { PV: 10_000 }, 700: { PV: 5_000, LEHRE: 5_000 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({ 1900: { PV: 10_000 }, 700: { LEHRE: 10_000 } });
  });

  it("lässt jeder von zwei zu viel bezahlten Sätzen den, der ihr zugefallen ist", () => {
    const entgelt = stand({ 0: { PV: 10_000, LEHRE: 10_000 } });
    const bezahlt = stand({ 1900: { PV: 10_000 }, 700: { LEHRE: 10_000 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({ 1900: { PV: 10_000 }, 700: { LEHRE: 10_000 } });
  });

  it("behält einer Kostenstelle vor, was zu einem Satz nur sie abgeben kann", () => {
    // Zu 0 % hat nur „PV“ berechnet: Ihre 50,00 € zu 7 % gleichen das aus, zu 19 % gibt „LEHRE“ ab
    const entgelt = stand({ 1900: { PV: 10_000, LEHRE: 10_000 }, 0: { PV: 10_000 } });
    const bezahlt = stand({ 1900: { PV: 7_500, LEHRE: 7_500 }, 700: { PV: 5_000, LEHRE: 5_000 }, 0: { PV: 5_000 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({
      1900: { PV: 10_000, LEHRE: 5_000 },
      700: { PV: 5_000, LEHRE: 5_000 },
      0: { PV: 5_000 },
    });
  });

  it("zählt, was zu einem Satz schon abgegeben ist, beim nächsten nicht noch einmal", () => {
    const entgelt = stand({ 1900: { PV: 10_000, ohne: 10_000 }, 0: { PV: 10_000, LEHRE: 10_000 } });
    const bezahlt = stand({ 1900: { PV: 7_000, ohne: 7_000 }, 700: { PV: 6_000, LEHRE: 4_000 }, 0: { PV: 8_000, LEHRE: 8_000 } });
    expect(brutto(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual({
      1900: { PV: 4_000, ohne: 10_000 },
      700: { PV: 6_000, LEHRE: 4_000 },
      0: { PV: 10_000, LEHRE: 6_000 },
    });
  });

  it("teilt, was zu einem Satz über das Entgelt hinaus erstattet ist, nach dem Entgelt dort", () => {
    const beide = stand({ 1900: { PV: 10_000, LEHRE: 10_000 }, 700: { PV: 10_000, LEHRE: 10_000 } });
    const ueberzahlt = stand({ 1900: { PV: 41_900, LEHRE: 38_100 }, 700: { LEHRE: -40_000 } });
    expect(brutto(kost1Ausgleich(ueberzahlt, beide, beide))).toEqual({ 1900: { PV: 40_000, LEHRE: 40_000 }, 700: { PV: -20_000, LEHRE: -20_000 } });
    const nurLehre = stand({ 1900: { PV: 10_000 }, 700: { LEHRE: 10_000 } });
    const erstattet = stand({ 1900: { PV: 40_000 }, 700: { LEHRE: -20_000 } });
    expect(brutto(kost1Ausgleich(erstattet, nurLehre, nurLehre))).toEqual({ 1900: { PV: 10_000, LEHRE: 30_000 }, 700: { LEHRE: -20_000 } });
  });

  it("behält Entgelt und Steuer eines Satzes, die sich durch Rundung aufheben", () => {
    const entgelt = stand({ 1900: { PV: 11_900 } });
    const bezahlt: Kost1JeSatz = new Map([...entgelt, [700, [{ kost1: "PV", base: 1, tax: -1 }]]]);
    expect(kost1Anteile(kost1Ausgleich(bezahlt, entgelt, entgelt))).toEqual(kost1Anteile(bezahlt));
  });

  it("Zufallsstände: Je Satz bleibt das Bezahlte, jede Kostenstelle hat brutto ihr Entgelt mit der Steuer ihres Satzes, und kein Satz weicht mehr ab als nötig", () => {
    const zufall = zufallsfolge(4268);
    const verteilt = (betrag: number): Kost1Betrag[] =>
      nachKost1(
        betrag,
        KOST1.map((kost1) => ({ kost1, betrag: 1 + zufall(9) })),
      );
    const alsStand = (jeSatz: readonly (readonly Kost1Betrag[])[]) =>
      stand(Object.fromEntries(SAETZE.map((rate, i) => [rate, Object.fromEntries(jeSatz[i]!.map(({ kost1, betrag }) => [kost1 ?? "ohne", betrag]))])));
    for (const _ of Array(3_000).keys()) {
      const berechnet = SAETZE.map(() => KOST1.map((kost1) => ({ kost1, betrag: zufall(3) ? (zufall(5) ? zufall(200_000) : -zufall(20_000)) : 0 })));
      const verschoben = [zufall(80_000) - 40_000, zufall(80_000) - 40_000];
      const jeSatz = [verschoben[0]!, verschoben[1]!, -verschoben[0]! - verschoben[1]!];
      const entgelt = alsStand(berechnet);
      const bezahlt = alsStand(berechnet.map((betraege, i) => verteilt(betraege.reduce((summe, { betrag }) => summe + betrag, 0) + jeSatz[i]!)));
      const ergebnis = kost1Ausgleich(bezahlt, entgelt, entgelt);
      expect(kost1Anteile(ergebnis)).toEqual(kost1Anteile(bezahlt));
      const umgekehrt = (von: Kost1JeSatz): Kost1JeSatz => new Map([...von].toReversed());
      expect(brutto(kost1Ausgleich(umgekehrt(bezahlt), umgekehrt(entgelt), entgelt))).toEqual(brutto(ergebnis));
      for (const [rate, teile] of ergebnis)
        for (const { base, tax } of teile) expect(Math.abs(tax - ((base + tax) * rate) / (10_000 + rate))).toBeLessThanOrEqual(3);
      for (const kost1 of KOST1) expect(jeKost1(ergebnis, kost1)).toBe(jeKost1(entgelt, kost1));
      for (const [i, rate] of SAETZE.entries()) {
        const abweichung = KOST1.reduce((summe, kost1) => summe + Math.abs(zu(ergebnis, rate, kost1) - zu(entgelt, rate, kost1)), 0);
        expect(abweichung).toBe(Math.abs(jeSatz[i]!));
      }
    }
  });
});

function zufallsfolge(start: number) {
  const folge = { wert: start };
  return (n: number) => {
    folge.wert = (folge.wert * 48_271) % 2_147_483_647;
    return folge.wert % n;
  };
}
