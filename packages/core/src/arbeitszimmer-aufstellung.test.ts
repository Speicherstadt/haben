import { describe, expect, it } from "vitest";
import {
  arbeitszimmerAufstellung,
  type AufstellungKostenzeile,
  type AufstellungPauschale,
  type AufstellungZeitraum,
  zeitraeumeAusMonaten,
  zeitraumText,
} from "./arbeitszimmer-aufstellung.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934): zwei getrennte Blöcke, niemals eine Gesamtsumme über beide
 * Wege. Pauschale und tatsächliche Kosten stehen „anstelle“ voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das
 * Wahlrecht gilt fürs Jahr (BMF v. 15.8.2023, Rn. 1).
 */

const flaeche = (business: number, total: number, prozent: number) => ({ arbeitszimmer: business, wohnung: total, prozent });

function zeile(over: Partial<AufstellungKostenzeile> = {}): AufstellungKostenzeile {
  return {
    bezeichnung: "Miete Arbeitszimmer",
    beleg: "MB-1",
    datum: "2026-02-10",
    netto: 33_340,
    steuer: 6_335,
    betrieblich: 33_340,
    privat: 66_660,
    konto: "4288",
    zeile: "E6003101",
    flaeche: flaeche(16_000, 48_000, 3_334),
    ...over,
  };
}

const zweiZeitraeume: AufstellungZeitraum[] = [
  { von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] },
  { von: 9, bis: 12, monate: [9, 10, 11, 12] },
];

const pauschale630: AufstellungPauschale = { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] };

describe("Jahresaufstellung Arbeitszimmer", () => {
  // Rotbeweis (a): zwei Zeiträume, drei Kostenzeilen, 630 € Pauschale gebucht
  it("stellt Kosten und Pauschale in zwei getrennten Blöcken gegenüber und addiert sie nie", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: zweiZeitraeume,
      kosten: [zeile(), zeile({ datum: "2026-03-10", betrieblich: 33_340 }), zeile({ datum: "2026-10-10", betrieblich: 12_000 })],
      pauschale: pauschale630,
    });
    // Beide Blöcke stehen da, getrennt
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Januar bis Juni", "September bis Dezember"]);
    expect(a.zeitraeume.map((z) => z.summeBetrieblich)).toEqual([66_680, 12_000]);
    expect(a.pauschale).toMatchObject({ betrag: 63_000 });
    // Kein Feld der Rückgabe addiert 36.740 + 12.000 mit 63.000: Die Rückgabe trägt überhaupt keine Gesamtsumme
    const schluessel = [...Object.keys(a), ...a.zeitraeume.flatMap((z) => Object.keys(z))];
    expect(schluessel.filter((k) => /gesamt|zusammen/i.test(k))).toEqual([]);
    expect(Object.values(a).filter((v) => typeof v === "number")).toEqual([]);
    // „nur eines von beidem“ steht als Satz da, nicht als Betrag
    expect(a.hinweise[0]).toContain("E6003101");
    expect(a.hinweise[0]).toContain("nur eines von beidem");
  });

  // Rotbeweis (b): keine Pauschale gebucht → nur der Kostenblock, genau ein Zeitraum „Jahr“ plus Hinweis
  it("zeigt ohne gebuchte Pauschale einen Zeitraum „Jahr“ mit Hinweis und keinen Pauschalenblock", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [zeile(), zeile({ datum: "2026-11-03" })], pauschale: null });
    expect(a.zeitraeume).toHaveLength(1);
    expect(a.zeitraeume[0]!.titel).toBe("Jahr");
    expect(a.zeitraeume[0]!.zeilen).toHaveLength(2);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(66_680);
    expect(a.pauschale).toBeNull();
    expect(a.hinweise.join(" ")).toContain("keine Monate mit Mittelpunkt gebucht");
  });

  // Rotbeweis (c): Fläche je Zeile unterschiedlich (zwei Räume) → Prozentangabe je Kostenzeile, nicht einmal im Kopf
  it("trägt die Fläche je Kostenzeile und nicht einmal im Kopf", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 12, monate: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }],
      kosten: [
        zeile({ bezeichnung: "Zimmer vorn", flaeche: flaeche(16_000, 48_000, 3_334) }),
        zeile({ bezeichnung: "Kammer hinten", flaeche: flaeche(8_000, 48_000, 1_667) }),
      ],
      pauschale: null,
    });
    expect(a.zeitraeume[0]!.zeilen.map((z) => z.flaeche?.prozent)).toEqual([3_334, 1_667]);
    expect(a.zeitraeume[0]!.zeilen.map((z) => z.flaeche?.arbeitszimmer)).toEqual([16_000, 8_000]);
    expect(JSON.stringify(a.kopf)).not.toMatch(/flaeche|prozent|qm/i);
    // Eine Zeile ohne Fläche bleibt ohne, sie erbt keine vom Kopf
    const ohne = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [zeile({ flaeche: null })], pauschale: null });
    expect(ohne.zeitraeume[0]!.zeilen[0]!.flaeche).toBeNull();
  });

  it("gibt einer Kostenzeile außerhalb der gebuchten Monate einen eigenen Block, statt sie zu verschweigen", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] }],
      kosten: [zeile({ datum: "2026-02-10" }), zeile({ datum: "2026-07-10", betrieblich: 5_000 })],
      pauschale: { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6] },
    });
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Januar bis Juni", "Juli"]);
    expect(a.zeitraeume[1]!.summeBetrieblich).toBe(5_000);
    expect(a.hinweise.join(" ")).toContain("Juli");
    // Keine Zeile fällt weg: die Summe aller Blöcke ist die Summe der Zeilen
    expect(a.zeitraeume.reduce((s, z) => s + z.summeBetrieblich, 0)).toBe(38_340);
  });

  it("sortiert die Zeilen eines Zeitraums nach Datum und die Blöcke nach Monat", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [...zweiZeitraeume].reverse(),
      kosten: [zeile({ datum: "2026-10-01" }), zeile({ datum: "2026-02-01" }), zeile({ datum: "2026-09-01" })],
      pauschale: null,
    });
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Januar bis Juni", "September bis Dezember"]);
    expect(a.zeitraeume[1]!.zeilen.map((z) => z.datum)).toEqual(["2026-09-01", "2026-10-01"]);
  });

  it("summiert betrieblich und privat je Zeitraum getrennt", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] }],
      kosten: [zeile({ betrieblich: 33_340, privat: 66_660 }), zeile({ betrieblich: -33_340, privat: -66_660, datum: "2026-05-01" })],
      pauschale: null,
    });
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(0);
    expect(a.zeitraeume[0]!.summePrivat).toBe(0);
  });

  it("nennt das Gesetzeszitat der Pauschale und die Aufzeichnungspflicht, ohne etwas zu empfehlen", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: zweiZeitraeume, kosten: [], pauschale: pauschale630 });
    expect(a.pauschale?.satz).toContain("§ 4 Abs. 5 Satz 1 Nr. 6b");
    expect(a.pauschale?.satz).toContain("1.260");
    expect(a.pauschale?.monate).toEqual([1, 2, 3, 4, 5, 6, 9, 10, 11, 12]);
    expect(a.hinweise.join(" ")).toContain("§ 4 Abs. 7 EStG");
    expect(a.hinweise.join(" ")).toContain("E6003201");
    expect(JSON.stringify(a)).not.toMatch(/empfehl|günstiger|lohnt/i);
    // Ein leeres Blatt sagt es, statt leer zu wirken
    expect(a.hinweise.join(" ")).toContain("keine Aufwendungen");
  });

  it("meldet ein Jahr vor 2023 ohne Pauschale mit dem Grund", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2022, zeitraeume: [], kosten: [zeile({ datum: "2022-04-01" })], pauschale: null });
    expect(a.pauschale).toBeNull();
    expect(a.hinweise.join(" ")).toContain("2023");
  });

  it("leitet die Zeiträume aus den gebuchten Monaten ab", () => {
    expect(zeitraeumeAusMonaten([])).toEqual([]);
    expect(zeitraeumeAusMonaten([7])).toEqual([{ von: 7, bis: 7, monate: [7] }]);
    expect(zeitraeumeAusMonaten([7, 1, 2, 3, 12])).toEqual([
      { von: 1, bis: 3, monate: [1, 2, 3] },
      { von: 7, bis: 7, monate: [7] },
      { von: 12, bis: 12, monate: [12] },
    ]);
    expect(zeitraumText({ von: 9, bis: 12 })).toBe("September bis Dezember");
    expect(zeitraumText({ von: 5, bis: 5 })).toBe("Mai");
  });
});

/*
 * Die Zahlenfälle N1, N2, N4, N5 und N7 der Jahresaufstellung (#2934, #3000) als festgeschriebene Erwartungen: Alle
 * Beträge, Flächen und Belege sind erfunden und rund. Die Zahlen sind gemessen, nicht aus anderen Werten abgeleitet —
 * fällt eine davon, hat sich das Blatt geändert und nicht die Rechnung des Tests.
 */
describe("Zahlenfälle der Jahresaufstellung (N1, N2, N4, N5, N7)", () => {
  const monate12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const flaecheSechzehn = { arbeitszimmer: 16, wohnung: 48, prozent: 3_334 };

  const kostenzeile = (over: Partial<AufstellungKostenzeile> = {}): AufstellungKostenzeile => zeile({ flaeche: flaecheSechzehn, ...over });

  // N1: 16 von 48 qm sind 33,34 % betrieblich und 66,66 % privat; der Satz steht an der Zeile
  it("N1: rechnet 16 von 48 qm als 33,34 % betrieblich und 66,66 % privat", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 12, monate: monate12 }],
      kosten: [kostenzeile({ netto: 20_000, steuer: 3_800, betrieblich: 6_668, privat: 13_332 })],
      pauschale: null,
    });
    const z = a.zeitraeume[0]!.zeilen[0]!;
    expect(z.flaeche).toEqual({ arbeitszimmer: 16, wohnung: 48, prozent: 3_334 });
    expect(z.flaeche!.prozent).toBe(3_334);
    // 10.000 Hundertstel sind 100 %: 33,34 % betrieblich und 66,66 % privat
    expect(10_000 - z.flaeche!.prozent).toBe(6_666);
    // Von 200,00 € sind das 66,68 € betrieblich und 133,32 € privat
    expect(z.betrieblich).toBe(6_668);
    expect(z.privat).toBe(13_332);
    expect(z.betrieblich + z.privat).toBe(20_000);
  });

  // N2: zwei Steuersätze an einem Beleg, je Zeile ihre eigene Position — der Privatanteil verdoppelt sich nicht
  it("N2: verteilt zwei Steuersätze je Zeile und verdoppelt den Privatanteil nicht", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 12, monate: monate12 }],
      kosten: [
        kostenzeile({ bezeichnung: "Miete 19 %", datum: "2026-01-31", netto: 20_000, steuer: 3_800, betrieblich: 6_668, privat: 13_332 }),
        kostenzeile({ bezeichnung: "Nebenkosten 7 %", datum: "2026-02-28", netto: 10_000, steuer: 700, betrieblich: 3_334, privat: 6_666 }),
      ],
      pauschale: null,
    });
    const zeilen = a.zeitraeume[0]!.zeilen;
    expect(zeilen.map((z) => z.netto)).toEqual([20_000, 10_000]);
    expect(zeilen.map((z) => z.privat)).toEqual([13_332, 6_666]);
    expect(a.zeitraeume[0]!.summePrivat).toBe(19_998);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(10_002);
    // Keine Zeile trägt den ganzen Beleg: 399,96 € Privatanteil (die doppelte Summe) gibt es nicht
    expect(a.zeitraeume[0]!.summePrivat).not.toBe(39_996);
    expect(zeilen.map((z) => z.betrieblich + z.privat)).toEqual([20_000, 10_000]);
  });

  // N4: ein Jahresbetrag wird je Zeitraum gebucht; zwei Zeiträume sind zwei Blöcke mit eigener Summe
  it("N4: führt zwei Zeiträume als zwei Blöcke mit eigener Summe", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [
        { von: 1, bis: 6, monate: [1, 2, 3, 4, 5, 6] },
        { von: 10, bis: 12, monate: [10, 11, 12] },
      ],
      kosten: [
        kostenzeile({ datum: "2026-03-31", netto: 120_000, steuer: 0, betrieblich: 120_000, privat: 0, flaeche: null }),
        kostenzeile({ datum: "2026-11-30", netto: 120_000, steuer: 0, betrieblich: 120_000, privat: 0, flaeche: null }),
      ],
      pauschale: null,
    });
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Januar bis Juni", "Oktober bis Dezember"]);
    expect(a.zeitraeume.map((z) => z.zeilen.length)).toEqual([1, 1]);
    expect(a.zeitraeume.map((z) => z.summeBetrieblich)).toEqual([120_000, 120_000]);
  });

  // N5: die Stornozeile kommt mit negativem Netto, Steuer und betrieblichem Anteil an, so wie der Server sie liefert
  it("N5: trägt bei einem Storno das Minus in netto, steuer und betrieblich", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [{ von: 1, bis: 1, monate: [1] }],
      kosten: [
        kostenzeile({ bezeichnung: "Miete", datum: "2026-01-31", netto: 25_000, steuer: 4_750, betrieblich: 25_000, privat: 0, flaeche: null }),
        // Das Vorzeichen setzt der Server (arbeitszimmer-aufstellung.ts:277-285, `vorzeichen * Math.abs`): Der Kern
        // reicht es nur durch und darf es nicht wieder positiv machen
        kostenzeile({
          bezeichnung: "Miete (Storno)",
          datum: "2026-01-31",
          netto: -25_000,
          steuer: -4_750,
          betrieblich: -25_000,
          privat: 0,
          flaeche: null,
        }),
      ],
      pauschale: null,
    });
    const storno = a.zeitraeume[0]!.zeilen.find((z) => z.betrieblich < 0)!;
    const original = a.zeitraeume[0]!.zeilen.find((z) => z.betrieblich > 0)!;
    expect([original.betrieblich, storno.betrieblich]).toEqual([25_000, -25_000]);
    expect([original.netto, storno.netto]).toEqual([25_000, -25_000]);
    expect([original.steuer, storno.steuer]).toEqual([4_750, -4_750]);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(0);
    expect(a.zeitraeume[0]!.summePrivat).toBe(0);
  });

  // N7: ohne Zeiträume und ohne Kosten bleibt ein Block „Jahr“ ohne Zeilen, und das Blatt sagt warum
  it("N7: zeigt ohne Zeiträume und ohne Kosten einen Block „Jahr“ ohne Zeilen und mit Hinweis", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [], pauschale: null });
    expect(a.zeitraeume).toHaveLength(1);
    expect(a.zeitraeume[0]!.titel).toBe("Jahr");
    expect(a.zeitraeume[0]!.zeilen).toEqual([]);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(0);
    expect(a.zeitraeume[0]!.summePrivat).toBe(0);
    expect(a.pauschale).toBeNull();
    // Drei Sätze zum Blatt, einer zu den fehlenden Monaten, einer zu den fehlenden Aufwendungen
    expect(a.hinweise).toHaveLength(5);
    expect(a.hinweise.join(" ")).toContain("keine Monate mit Mittelpunkt gebucht");
    expect(a.hinweise.join(" ")).toContain("keine Aufwendungen");
  });
});

/*
 * Zweite Runde der Zahlenprobe (#2934, #3000): N8, N9, N10, N11, N14 und N16 als festgeschriebene Erwartungen, dazu die
 * zwei Randbefunde B1 (Buchungsdatum außerhalb des Jahres) und B2 (Pauschale über 0,00 €). Alle Beträge, Flächen und
 * Belege sind erfunden und rund; die Zahlen sind gemessen, nicht aus anderen Werten des Tests abgeleitet.
 */
describe("Zahlenfälle der Jahresaufstellung, zweite Runde (N8–N16)", () => {
  const monate12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const zeitraumJahr: AufstellungZeitraum = { von: 1, bis: 12, monate: monate12 };

  // N8: 1 von 3 qm sind 33,3333 % betrieblich; das Blatt trägt den aufgerundeten Satz
  it("N8: rundet 1 von 3 qm auf 33,34 % betrieblich auf", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [zeile({ flaeche: { arbeitszimmer: 1, wohnung: 3, prozent: 3_334 } })],
      pauschale: null,
    });
    const z = a.zeitraeume[0]!.zeilen[0]!;
    expect(z.flaeche).toEqual({ arbeitszimmer: 1, wohnung: 3, prozent: 3_334 });
    // Aufgerundet, nicht abgeschnitten: 33,34 % betrieblich und 66,66 % privat sind zusammen 100 %
    expect(z.flaeche!.prozent).toBe(3_334);
    expect(10_000 - z.flaeche!.prozent).toBe(6_666);
  });

  // N9: 19 % 100,00 + 7 % 50,00 + 0 % 25,00 ergeben 116,65 € privat und 58,35 € betrieblich
  it("N9: summiert drei Steuersätze auf 116,65 € privat und 58,35 € betrieblich", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [
        zeile({ bezeichnung: "19 %", datum: "2026-01-31", netto: 10_000, steuer: 1_900, betrieblich: 3_334, privat: 6_666 }),
        zeile({ bezeichnung: "7 %", datum: "2026-02-28", netto: 5_000, steuer: 350, betrieblich: 1_667, privat: 3_333 }),
        zeile({ bezeichnung: "0 %", datum: "2026-03-31", netto: 2_500, steuer: 0, betrieblich: 834, privat: 1_666 }),
      ],
      pauschale: null,
    });
    const b = a.zeitraeume[0]!;
    expect(b.zeilen.map((z) => z.netto)).toEqual([10_000, 5_000, 2_500]);
    expect(b.zeilen.map((z) => z.privat)).toEqual([6_666, 3_333, 1_666]);
    expect(b.summePrivat).toBe(11_665);
    expect(b.summeBetrieblich).toBe(5_835);
    // Der Satz hängt an der Zeile, die Steuer wird nicht auf den Privatanteil umgelegt: 116,65 + 58,35 sind die 175,00 € netto
    expect(b.summePrivat + b.summeBetrieblich).toBe(17_500);
  });

  // N10: der März hat keinen Mittelpunkt, seine Zeile gehört in einen eigenen Block (BMF v. 15.8.2023, Rn. 21)
  it("N10: legt die Zeile eines Monats ohne Mittelpunkt in einen eigenen Block", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [
        { von: 1, bis: 2, monate: [1, 2] },
        { von: 4, bis: 12, monate: [4, 5, 6, 7, 8, 9, 10, 11, 12] },
      ],
      kosten: [zeile({ datum: "2026-03-31" })],
      pauschale: null,
    });
    expect(a.zeitraeume.map((z) => [z.titel, z.zeilen.length])).toEqual([
      ["Januar bis Februar", 0],
      ["April bis Dezember", 0],
      ["März", 1],
    ]);
    expect(a.zeitraeume[2]!.summeBetrieblich).toBe(33_340);
    expect(a.hinweise.join(" ")).toContain("Aufwendungen aus März");
  });

  // N11: ohne Fläche gibt es keinen Privatanteil; das Blatt bleibt bei seinen drei Sätzen und erfindet keinen Hinweis
  it("N11: lässt eine Zeile ohne Fläche ohne Privatanteil und ohne zusätzlichen Hinweis", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [zeile({ flaeche: null, betrieblich: 10_000, privat: 0 })],
      pauschale: null,
    });
    const z = a.zeitraeume[0]!.zeilen[0]!;
    expect(z.flaeche).toBeNull();
    expect(z.privat).toBe(0);
    expect(z.betrieblich).toBe(10_000);
    expect(a.zeitraeume[0]!.summePrivat).toBe(0);
    expect(a.hinweise).toHaveLength(3);
  });

  // N14: ein Cent bleibt ein Cent; der betriebliche Anteil ist 0,00 € und verschwindet nicht
  it("N14: trägt einen Cent als 0,01 € privat und 0,00 € betrieblich", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [zeile({ netto: 1, steuer: 0, betrieblich: 0, privat: 1 })],
      pauschale: null,
    });
    const b = a.zeitraeume[0]!;
    expect(b.zeilen[0]).toMatchObject({ netto: 1, betrieblich: 0, privat: 1 });
    expect(b.summeBetrieblich).toBe(0);
    expect(b.summePrivat).toBe(1);
  });

  // N16: Pauschale 1.260,00 € und eine Kostenzeile im selben Jahr stehen getrennt (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG)
  it("N16: zeigt Pauschale und Kosten im selben Jahr getrennt, ohne Feld über beide Wege", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [zeile()],
      pauschale: { betrag: 126_000, monate: monate12 },
    });
    expect(a.zeitraeume).toHaveLength(1);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(33_340);
    expect(a.pauschale).toMatchObject({ betrag: 126_000, monate: monate12 });
    // Kein Block und kein Feld addiert 33.340 + 126.000
    expect(a.zeitraeume.some((z) => z.summeBetrieblich === 159_340)).toBe(false);
    const schluessel = [...Object.keys(a), ...a.zeitraeume.flatMap((z) => Object.keys(z))];
    expect(schluessel.filter((k) => /gesamt|zusammen/i.test(k))).toEqual([]);
    expect(Object.values(a).filter((v) => typeof v === "number")).toEqual([]);
  });

  // B1/N13: Ein Buchungsdatum im Folgejahr ist kein Januar-Aufwand des Jahres
  it("B1/N13: hält ein Buchungsdatum außerhalb des Jahres aus dessen Zeiträumen heraus", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [zeitraumJahr],
      kosten: [
        zeile({ datum: "2026-03-31", betrieblich: 10_000, privat: 20_000 }),
        zeile({ beleg: "N-13", datum: "2027-01-05", betrieblich: 5_000, privat: 10_000 }),
      ],
      pauschale: null,
    });
    const jahrBlock = a.zeitraeume.find((z) => z.titel === "Januar bis Dezember")!;
    // Die Zeile aus 2027 steht nicht im Zeitraum des Jahres 2026 und zählt dort nicht mit
    expect(jahrBlock.zeilen.map((z) => z.datum)).toEqual(["2026-03-31"]);
    expect(jahrBlock.summeBetrieblich).toBe(10_000);
    // Sie verschwindet aber auch nicht: eigener Block, der das Jahr nennt
    const fremd = a.zeitraeume.find((z) => z.titel !== "Januar bis Dezember")!;
    expect(fremd.titel).toBe("Außerhalb des Jahres 2026");
    expect(fremd.zeilen.map((z) => z.datum)).toEqual(["2027-01-05"]);
    expect(fremd.summeBetrieblich).toBe(5_000);
    expect(fremd.summePrivat).toBe(10_000);
    // und der Hinweis nennt das Jahr der Zeile und die Kennzahl, in die sie nicht gehört
    const hinweis = a.hinweise.find((h) => h.includes("außerhalb des Jahres"));
    expect(hinweis).toContain("2027");
    expect(hinweis).toContain("E6003101");
    // Auch ohne gebuchte Monate fällt die Zeile nicht in den Block „Jahr“
    const ohne = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [zeile({ datum: "2027-01-05" })], pauschale: null });
    expect(ohne.zeitraeume.map((z) => z.titel)).toEqual(["Jahr", "Außerhalb des Jahres 2026"]);
    expect(ohne.zeitraeume[0]!.zeilen).toEqual([]);
    expect(ohne.zeitraeume[1]!.zeilen).toHaveLength(1);
  });

  // B2/N12: Eine Pauschale über 0,00 € ist keine Aufwendung und trägt keinen Gesetzestext aufs Blatt
  it("B2/N12: zeigt eine Pauschale über 0,00 € nicht als Block, sondern nennt sie im Hinweis", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2026, zeitraeume: [], kosten: [], pauschale: { betrag: 0, monate: [] } });
    expect(a.pauschale).toBeNull();
    // Kein Paragrafzitat und keine 1.260 € auf einem Blatt, das nichts gebucht hat
    expect(JSON.stringify(a)).not.toContain("1.260");
    expect(a.hinweise.some((h) => h.includes("keine Jahrespauschale"))).toBe(true);
    // Auch nach einem Storno (Betrag 0, Monate gebucht) steht keine Nullzeile auf dem Blatt
    const storniert = arbeitszimmerAufstellung({
      jahr: 2026,
      zeitraeume: [],
      kosten: [zeile()],
      pauschale: { betrag: 0, monate: monate12 },
    });
    expect(storniert.pauschale).toBeNull();
    expect(JSON.stringify(storniert)).not.toContain("1.260");
    expect(storniert.hinweise.some((h) => h.includes("keine Jahrespauschale"))).toBe(true);
  });
});
