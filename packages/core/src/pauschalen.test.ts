import { describe, expect, it } from "vitest";
import { fruehereKontoNamen } from "./kontenaenderungen.ts";
import {
  entfernungspauschale,
  homeofficeSatz,
  jahrespauschaleArbeitszimmer,
  PAUSCHALE_KONTEN,
  PAUSCHALE_LABEL,
  pauschaleArtDesKontos,
  pauschaleMonateAusDetails,
  pauschaleKontoNamen,
  verpflegungBetrag,
  volleKilometer,
} from "./pauschalen.ts";

describe("Pauschalen", () => {
  // § 4 Abs. 5 Satz 1 Nr. 6b EStG: 1.260 € im Jahr, 105 € je vollem Kalendermonat ohne Mittelpunkt. Die Vorschrift
  // gilt ab 2023. Die Beträge stehen ausgerechnet da: Ändert jemand 10.500 auf einen anderen Cent-Satz, fällt hier eine Zahl.
  it("Jahrespauschale Arbeitszimmer: 105 € je Monat mit Mittelpunkt, ab 2023, höchstens zwölf Monate", () => {
    const ersteMonate = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(jahrespauschaleArbeitszimmer(2023, ersteMonate(12))).toBe(126_000);
    expect(jahrespauschaleArbeitszimmer(2024, ersteMonate(12))).toBe(126_000);
    expect(jahrespauschaleArbeitszimmer(2025, ersteMonate(11))).toBe(115_500);
    // BMF-Schreiben vom 15.8.2023, Rn. 21: Mittelpunkt Juni bis Dezember, 7/12 = 735 €
    expect(jahrespauschaleArbeitszimmer(2025, [6, 7, 8, 9, 10, 11, 12])).toBe(73_500);
    expect(jahrespauschaleArbeitszimmer(2025, [3])).toBe(10_500);
    // Vor 2023 gab es die Pauschale nicht
    expect(jahrespauschaleArbeitszimmer(2022, ersteMonate(12))).toBe(0);
    // Jeder Monat zählt einmal, nur Januar bis Dezember
    expect(jahrespauschaleArbeitszimmer(2025, [1, 1, 2])).toBe(21_000);
    expect(jahrespauschaleArbeitszimmer(2025, [0, 13, 5])).toBe(10_500);
    expect(jahrespauschaleArbeitszimmer(2025, [])).toBe(0);
  });

  it("liest die Monate einer gebuchten Jahrespauschale aus ihren Details (#2391)", () => {
    expect(pauschaleMonateAusDetails({ jahr: 2025, monate: [9, 7, 7, 13] })).toEqual([7, 9]);
    expect(pauschaleMonateAusDetails({ tage: 12 })).toEqual([]);
  });

  it("Homeoffice: 6 € für bis zu 210 Tage ab 2023, davor 5 € für 120 Tage", () => {
    expect(homeofficeSatz(2025)).toEqual({ proTag: 600, maxTage: 210 });
    expect(homeofficeSatz(2022)).toEqual({ proTag: 500, maxTage: 120 });
    expect(homeofficeSatz(2019)).toBeNull();
  });

  it("Verpflegung: 14 €, 28 € voller Tag, Kürzung bei gestellten Mahlzeiten", () => {
    expect(verpflegungBetrag(2025, "eintaegig")).toBe(1400);
    expect(verpflegungBetrag(2025, "anreise")).toBe(1400);
    expect(verpflegungBetrag(2025, "ganztag")).toBe(2800);
    // Frühstück im Hotel: 28 € − 5,60 €
    expect(verpflegungBetrag(2025, "ganztag", { fruehstueck: true })).toBe(2240);
    // Abreisetag mit Frühstück: 14 € − 5,60 €
    expect(verpflegungBetrag(2025, "abreise", { fruehstueck: true })).toBe(840);
    // Alle Mahlzeiten gestellt: nichts übrig, nie negativ
    expect(verpflegungBetrag(2025, "eintaegig", { mittag: true, abend: true })).toBe(0);
    expect(verpflegungBetrag(2019, "ganztag")).toBe(2400);
  });

  // Wege Wohnung–Betriebsstätte (#895): § 4 Abs. 5 Satz 1 Nr. 6 Satz 2 EStG verweist für die Abgeltung auf § 9 Abs. 1 Satz 3 Nr. 4 EStG
  it("Entfernungspauschale: je Tag und vollem Kilometer, 2021, 2025 und 2026 verschieden", () => {
    // 15 Tage × 12 km: bis 2025 0,30 €, ab 2026 0,38 € ab dem ersten Kilometer
    expect(entfernungspauschale(2021, 15, 12)).toBe(5400);
    expect(entfernungspauschale(2025, 15, 12)).toBe(5400);
    expect(entfernungspauschale(2026, 15, 12)).toBe(6840);
    // 10 Tage × 25 km: ab dem 21. Kilometer 0,35 € (2021) bzw. 0,38 € (2025), 2026 überall 0,38 €
    expect(entfernungspauschale(2021, 10, 25)).toBe(7750);
    expect(entfernungspauschale(2025, 10, 25)).toBe(7900);
    expect(entfernungspauschale(2026, 10, 25)).toBe(9500);
    // nur volle Kilometer
    expect(entfernungspauschale(2026, 1, 12.9)).toBe(456);
    // 220 Tage, 30 km: 20 × 0,30 € + 10 × 0,38 € = 9,80 € je Tag; ohne Tage nichts
    expect(entfernungspauschale(2025, 220, 30)).toBe(2_156_00);
    expect(entfernungspauschale(2020, 220, 30)).toBe(1_980_00);
    expect(entfernungspauschale(2025, 0, 30)).toBe(0);
  });

  // § 9 Abs. 1 Satz 3 Nr. 4 Satz 2 EStG: nur volle Kilometer; „12,5“ darf nie 125 km werden
  it("Kilometer aus der Eingabe: Komma als Dezimaltrenner, Punkt als Tausenderpunkt, nur volle Kilometer", () => {
    expect(volleKilometer("12")).toBe(12);
    expect(volleKilometer("12,5")).toBe(12);
    expect(volleKilometer("12,9")).toBe(12);
    expect(volleKilometer("1.200")).toBe(1200);
    expect(volleKilometer("0,5")).toBe(0);
    expect(volleKilometer("")).toBe(0);
    expect(volleKilometer("abc")).toBe(0);
  });

  it("Entfernungspauschale: eigene Art mit Konto 4678 (SKR03) und 6688 (SKR04), abziehbarer Anteil", () => {
    expect(PAUSCHALE_LABEL.entfernung).toBe("Wege zwischen Wohnung und Betriebsstätte");
    expect(PAUSCHALE_KONTEN.entfernung.SKR03.konto).toBe("4678");
    expect(PAUSCHALE_KONTEN.entfernung.SKR04.konto).toBe("6688");
    expect(PAUSCHALE_KONTEN.entfernung.SKR03.name).toMatch(/Wohnung und Betriebsstätte.*abziehbarer Anteil/);
  });

  it("Homeoffice auf dem Konto der Tagespauschale, nicht auf dem des Arbeitszimmers (#2015)", () => {
    // DATEV-Kontenrahmen 2026: SKR03 4287 bzw. SKR04 6347; 4288 bzw. 6348 ist das häusliche Arbeitszimmer (abziehbarer Anteil)
    const name = "Tagespauschale für die Tätigkeit in der häuslichen Wohnung";
    expect(PAUSCHALE_KONTEN.homeoffice).toEqual({ SKR03: { konto: "4287", name }, SKR04: { konto: "6347", name } });
  });

  it("kennt das frühere Konto der Homeoffice-Pauschale mit dem Namen aus dem DATEV-Kontenrahmen (#2015)", () => {
    for (const [kr, heute, frueher] of [
      ["SKR03", "4287", "4288"],
      ["SKR04", "6347", "6348"],
    ] as const) {
      expect([pauschaleArtDesKontos(kr, heute), pauschaleArtDesKontos(kr, frueher), pauschaleArtDesKontos(kr, "1890")]).toEqual([
        "homeoffice",
        "homeoffice",
        null,
      ]);
      // Den Namen des früheren Kontos führt die Liste der Kontenänderungen
      expect({ ...pauschaleKontoNamen(kr), ...fruehereKontoNamen(kr) }).toMatchObject({
        [heute]: "Tagespauschale für die Tätigkeit in der häuslichen Wohnung",
        [frueher]: "Aufwendungen für ein häusliches Arbeitszimmer (abziehbarer Anteil)",
        [PAUSCHALE_KONTEN.fahrt[kr].konto]: PAUSCHALE_KONTEN.fahrt[kr].name,
      });
    }
    // Im SKR03 bedeutet 6348 nichts
    expect(pauschaleArtDesKontos("SKR03", "6348")).toBeNull();
  });
});
