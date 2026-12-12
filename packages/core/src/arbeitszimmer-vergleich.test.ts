import { describe, expect, it } from "vitest";
import { arbeitszimmerVergleich } from "./arbeitszimmer-vergleich.ts";

/*
 * Die Gegenüberstellung fürs häusliche Arbeitszimmer (#2934): tatsächliche Kosten gegen die Jahrespauschale.
 * Die Zahlen sind die des Plans (Fassung 4): 14,77 von 80,42 qm ergeben 18,37 % betrieblich, 1.150 €/Monat Miete
 * sind 253.506 Cent Beleganteil, die Pauschale 126.000 Cent.
 */

const GANZJAHR = Array.from({ length: 12 }, (_, i) => i + 1);
const OHNE_MAERZ_UND_SEPTEMBER = GANZJAHR.filter((monat) => monat !== 3 && monat !== 9);

describe("arbeitszimmerVergleich", () => {
  it("stellt ohne gebuchte Pauschale die Belege der gesetzlichen Pauschale gegenüber (Hauptfall)", () => {
    // null heißt: keine Pauschale gebucht. Dann gilt die gesetzliche Pauschale für zwölf Monate, nicht null Monate.
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 253_506, monateMitMittelpunkt: null });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", pauschale: 126_000, belege: 253_506, differenz: 127_506 });
    expect(ergebnis.satz).toContain("keine Jahrespauschale gebucht");
    expect(ergebnis.satz).toContain("zwölf Monate");
  });

  it("nimmt bei gebuchter Pauschale den gebuchten Beleganteil, wie er je Monat gerundet wird", () => {
    // 12 × 211,25 € statt 2.535,06 € exakt: gebucht wird je Monat kaufmännisch auf Cent gerundet
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 253_500, monateMitMittelpunkt: GANZJAHR });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", pauschale: 126_000, belege: 253_500, differenz: 127_500 });
  });

  it("kürzt die gebuchte Pauschale im Teiljahr und liefert keine Differenz", () => {
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 253_506, monateMitMittelpunkt: OHNE_MAERZ_UND_SEPTEMBER });
    expect(ergebnis).toMatchObject({ art: "teiljahr", pauschale: 105_000, belege: 253_506 });
    expect(ergebnis.art === "teiljahr" && ergebnis.monateOhneMittelpunkt).toEqual([3, 9]);
    expect(ergebnis).not.toHaveProperty("differenz");
    expect(ergebnis.satz).toContain("März");
    expect(ergebnis.satz).toContain("September");
  });

  it("sagt bei gebuchter Pauschale ohne einen Monat mit Mittelpunkt, dass nichts abziehbar ist", () => {
    // [] ist nicht null: Die Pauschale ist gebucht, aber kein Monat trägt einen Mittelpunkt
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 253_506, monateMitMittelpunkt: [] });
    expect(ergebnis.art).toBe("ohneMittelpunkt");
    expect(ergebnis).not.toHaveProperty("pauschale");
    expect(ergebnis).not.toHaveProperty("differenz");
    expect(ergebnis.satz).toContain("weder die Pauschale noch der Aufwand abziehbar");
    expect(ergebnis.satz).toContain("2.535,06");
  });

  it("zeigt in der kleinen Wohnung, dass die Pauschale vorn liegt", () => {
    // 6.000 € × 18,37 % = 110.220 Cent gegen 126.000 Cent: die Pauschale ist um 157,80 € höher
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 110_220, monateMitMittelpunkt: null });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", pauschale: 126_000, belege: 110_220, differenz: -15_780 });
    expect(ergebnis.satz).toContain("157,80");
    expect(ergebnis.satz).toContain("Pauschale");
  });

  it("verneint das Wahlrecht vor 2023, ohne den Abzug bis 1.250 € zu unterschlagen", () => {
    const ergebnis = arbeitszimmerVergleich({ jahr: 2022, beleganteil: 253_506, monateMitMittelpunkt: null });
    expect(ergebnis).toMatchObject({ art: "keinWahlrecht", pauschale: 0, belege: 253_506 });
    expect(ergebnis.satz).toContain("1.250");
    expect(ergebnis.satz).not.toContain("nichts abziehbar");
  });

  it("nennt eine Erstattung als Erstattung und rechnet sie negativ", () => {
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: -50_000, monateMitMittelpunkt: GANZJAHR });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", pauschale: 126_000, belege: -50_000, differenz: -176_000 });
    expect(ergebnis.satz).toContain("Erstattung");
    expect(ergebnis.satz).toContain("500,00");
  });

  it("rechnet den gebuchten Ganzjahresfall ohne Annahmehinweis", () => {
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil: 300_000, monateMitMittelpunkt: GANZJAHR });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", pauschale: 126_000, differenz: 174_000 });
    expect(ergebnis.satz).not.toContain("keine Jahrespauschale gebucht");
  });
});
