import { describe, expect, it } from "vitest";
import { jahresbetragBis, steuerRuecklage } from "./steuer-ruecklage.ts";

/** Beispiel aus docs/liquiditaet-ruecklage.md: 30 % von 40.000 €, 3 × 2.000 € gezahlt, 1.900 € Umsatzsteuer, 7.000 € auf den Konten */
const BEISPIEL = { gewinn: 4_000_000, satz: 3_000, gezahlt: 600_000, umsatzsteuer: 190_000, vorhanden: 700_000 };

describe("steuerRuecklage", () => {
  it("rechnet Anteil vom Gewinn minus Vorauszahlungen plus Umsatzsteuer gegen den Kontostand", () => {
    expect(steuerRuecklage(BEISPIEL)).toEqual({ anteil: 1_200_000, einkommensteuer: 600_000, bedarf: 790_000, fehlt: 90_000 });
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

describe("jahresbetragBis: geschätzter Gewinnanteil anteilig (#4219)", () => {
  it("rechnet 12.000 € im Jahr Ende September auf 9.000 €", () => {
    expect(jahresbetragBis(1_200_000, "2026-09-30")).toBe(900_000);
  });

  it("zählt jeden Monat gleich und den laufenden nach Tagen", () => {
    expect(jahresbetragBis(1_200_000, "2026-01-31")).toBe(100_000);
    expect(jahresbetragBis(1_200_000, "2026-09-15")).toBe(850_000);
    expect(jahresbetragBis(1_200_000, "2026-12-31")).toBe(1_200_000);
    // 1 von 31 Tagen: 3.225,8 Cent
    expect(jahresbetragBis(1_200_000, "2026-01-01")).toBe(3_226);
  });

  it("nimmt im Schaltjahr 29 Tage für den Februar", () => {
    expect(jahresbetragBis(1_200_000, "2028-02-29")).toBe(200_000);
    expect(jahresbetragBis(1_200_000, "2027-02-28")).toBe(200_000);
  });

  it("rechnet einen erwarteten Verlust genauso und rundet symmetrisch", () => {
    expect(jahresbetragBis(-1_200_000, "2026-09-30")).toBe(-900_000);
    expect(jahresbetragBis(-1_200_000, "2026-01-01")).toBe(-3_226);
  });
});
