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
