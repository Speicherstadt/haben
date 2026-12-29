import { describe, expect, it } from "vitest";
import { steuerRuecklage } from "./steuer-ruecklage.ts";

/** Ohne Gewerbesteuer: 30 % von 40.000 €, 3 × 2.000 € gezahlt, 1.900 € Umsatzsteuer, 7.000 € auf den Konten */
const BEISPIEL = { gewinn: 4_000_000, satz: 3_000, gezahlt: 600_000, umsatzsteuer: 190_000, vorhanden: 700_000 };

describe("steuerRuecklage", () => {
  it("rechnet Anteil vom Gewinn minus Vorauszahlungen plus Umsatzsteuer gegen den Kontostand", () => {
    expect(steuerRuecklage(BEISPIEL)).toEqual({ anteil: 1_200_000, einkommensteuer: 600_000, gewerbesteuer: 0, bedarf: 790_000, fehlt: 90_000 });
  });

  it("rechnet nur den Rest der Gewerbesteuer dazu, getrennt von Einkommen- und Umsatzsteuer", () => {
    const mit = (gezahlt: number) => steuerRuecklage({ ...BEISPIEL, gewinn: 6_000_000, gewerbe: { betrag: 509_220, gezahlt } });
    // Beispiel aus docs/liquiditaet-ruecklage.md: 18.000 − 6.000 + 2.092,20 + 1.900 = 15.992,20 €
    expect(mit(300_000)).toEqual({ anteil: 1_800_000, einkommensteuer: 1_200_000, gewerbesteuer: 209_220, bedarf: 1_599_220, fehlt: 899_220 });
    expect(mit(600_000)).toMatchObject({ gewerbesteuer: 0, bedarf: 1_390_000, fehlt: 690_000 });
    expect(mit(-1_000)).toMatchObject({ gewerbesteuer: 510_220, bedarf: 1_900_220 });
  });

  it("ist gedeckt, sobald der Kontostand reicht, auch auf den Cent genau", () => {
    expect(steuerRuecklage({ ...BEISPIEL, vorhanden: 790_000 }).fehlt).toBe(0);
    expect(steuerRuecklage({ ...BEISPIEL, vorhanden: 789_999 }).fehlt).toBe(1);
    expect(steuerRuecklage({ ...BEISPIEL, vorhanden: 2_000_000 }).fehlt).toBe(0);
  });

  it("ein überzogenes Konto vergrößert, was fehlt", () => {
    expect(steuerRuecklage({ ...BEISPIEL, vorhanden: -10_000 }).fehlt).toBe(800_000);
  });

  it("ohne bekannten Kontostand gibt es kein Ergebnis, den Bedarf schon", () => {
    expect(steuerRuecklage({ ...BEISPIEL, vorhanden: null })).toMatchObject({ bedarf: 790_000, fehlt: null });
  });

  it("bei einem Verlust ist nichts für die Einkommensteuer zurückzulegen", () => {
    expect(steuerRuecklage({ ...BEISPIEL, gewinn: -500_000, gezahlt: 0 })).toMatchObject({ anteil: 0, einkommensteuer: 0, bedarf: 190_000 });
  });

  it("zu hohe Vorauszahlungen mindern die Umsatzsteuer nicht", () => {
    expect(steuerRuecklage({ ...BEISPIEL, gezahlt: 1_500_000 })).toMatchObject({ einkommensteuer: 0, bedarf: 190_000 });
  });

  it("mehr erstattet als gezahlt erhöht, was zurückzulegen ist", () => {
    expect(steuerRuecklage({ ...BEISPIEL, gezahlt: -50_000 }).einkommensteuer).toBe(1_250_000);
  });

  it("rundet den Anteil kaufmännisch auf den Cent", () => {
    // 32,5 % von 33,34 € sind 10,8355 €; 50 % von 0,01 € ist ein halber Cent
    expect(steuerRuecklage({ ...BEISPIEL, gewinn: 3_334, satz: 3_250 }).anteil).toBe(1_084);
    expect(steuerRuecklage({ ...BEISPIEL, gewinn: 1, satz: 5_000 }).anteil).toBe(1);
  });
});
