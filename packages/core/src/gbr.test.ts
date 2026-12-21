import { describe, expect, it } from "vitest";
import {
  ANLAGE_SE_ZEILE,
  gewinnanteile,
  isKapitalgesellschaft,
  OHNE_SONDERBETRIEB,
  privatSeite,
  privatZulaessig,
  sonderergebnisse,
  steuerartenFor,
  unterartPasst,
  VERGUETUNG_UNTERARTEN,
} from "./index.ts";

// Die Reihenfolge entspricht der stabilen Beteiligtennummer.
describe("GbR", () => {
  it("ermittelt den Gewinn per EÜR und führt keine persönlichen Steuern der Beteiligten", () => {
    expect(isKapitalgesellschaft("gbr")).toBe(false);
    expect(privatZulaessig("gbr")).toBe(true);
    expect(steuerartenFor("gbr")).toEqual(["ust", "gewst"]);
  });

  it("verteilt Gewinn und Verlust in ganzen Cent nach den größten Resten", () => {
    expect(gewinnanteile(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(gewinnanteile(-101, [1, 1, 1])).toEqual([-34, -34, -33]);
    expect(gewinnanteile(3, [1, 2, 2, 0])).toEqual([1, 1, 1, 0]);
  });

  it("verteilt auch große Centbeträge ohne Rundungsverlust", () => {
    const gewinn = Number.MAX_SAFE_INTEGER;
    expect(gewinnanteile(gewinn, [1_000_000, 1_000_000]).reduce((sum, anteil) => sum + anteil, 0)).toBe(gewinn);
  });

  it("zählt alle Privatkonten des Kontenrahmens, Einlagen 1890–1899 bzw. 2180–2199", () => {
    const seiten = (kontenrahmen: "SKR03" | "SKR04", konten: string[]) => konten.map((konto) => privatSeite(kontenrahmen, konto));
    expect(seiten("SKR03", ["1800", "1810", "1889", "1890", "1899", "1799", "1900", "18100"])).toEqual([
      "entnahme",
      "entnahme",
      "entnahme",
      "einlage",
      "einlage",
      null,
      null,
      null,
    ]);
    // DATEV SKR04: Sonderausgaben, Spenden, außergewöhnliche Belastungen und Grundstück stehen hinter den Einlagen (2200–2399)
    expect(seiten("SKR04", ["2100", "2150", "2179", "2180", "2199", "2200", "2399", "2099", "2400"])).toEqual([
      "entnahme",
      "entnahme",
      "entnahme",
      "einlage",
      "einlage",
      "entnahme",
      "entnahme",
      null,
      null,
    ]);
  });

  // DATEV SKR04 2200 und 2230 Sonderausgaben, 2250 Zuwendungen, Spenden (ACCOUNTS.SKR04.spenden), 2280 außergewöhnliche
  // Belastungen (legacy-kontoart.ts), 2300 Grundstücksaufwand, 2350 Grundstücksertrag; in SKR03 1820 bis 1870
  it("zählt SKR04 2200 bis 2399 wie SKR03 1820 bis 1879 als Entnahme", () => {
    const skr03 = ["1820", "1830", "1840", "1850", "1860", "1870"].map((konto) => privatSeite("SKR03", konto));
    const skr04 = ["2200", "2230", "2250", "2280", "2300", "2350"].map((konto) => privatSeite("SKR04", konto));
    expect(skr03).toEqual(Array(6).fill("entnahme"));
    expect(skr04).toEqual(skr03);
  });
});

describe("GbR: Sonderbetrieb (#2541)", () => {
  it("summiert je Gesellschafter: Einnahmen + Vergütungen − Ausgaben", () => {
    const ergebnisse = sonderergebnisse([
      { partnerNumber: 1, kind: "verguetung", amount: 1_000 },
      { partnerNumber: 1, kind: "ausgabe", amount: 300 },
      { partnerNumber: 2, kind: "einnahme", amount: 50 },
      { partnerNumber: 1, kind: "einnahme", amount: 20 },
    ]);
    expect(ergebnisse.get(1)).toEqual({ einnahmen: 20, ausgaben: 300, verguetungen: 1_000, ergebnis: 720 });
    expect(ergebnisse.get(2)).toEqual({ einnahmen: 50, ausgaben: 0, verguetungen: 0, ergebnis: 50 });
    expect(ergebnisse.has(3)).toBe(false);
    expect(sonderergebnisse([]).size).toBe(0);
  });

  it("zählt Zinsen als Sonderbetriebsausgabe (#2541)", () => {
    const posten = [
      { partnerNumber: 1, kind: "ausgabe", subkind: "zinsen", amount: 400 },
      { partnerNumber: 1, kind: "ausgabe", subkind: null, amount: 100 },
      { partnerNumber: 1, kind: "ausgabe", subkind: "zinsen", amount: 5 },
      { partnerNumber: 2, kind: "verguetung", subkind: null, amount: 50 },
    ] as const;
    expect(sonderergebnisse(posten).get(1)).toEqual({ einnahmen: 0, ausgaben: 505, verguetungen: 0, ergebnis: -505 });
  });

  it("verändert die leere Vorlage nicht", () => {
    sonderergebnisse([{ partnerNumber: 1, kind: "ausgabe", amount: 5 }]);
    expect(OHNE_SONDERBETRIEB).toEqual({ einnahmen: 0, ausgaben: 0, verguetungen: 0, ergebnis: 0 });
  });
});

/* Unterarten (#2541): Anlage SE 2025, Zeile 8 Tätigkeit, 9 Darlehen, 10 Überlassung von Wirtschaftsgütern */
describe("GbR: Unterarten im Sonderbetrieb", () => {
  it("ordnet jede Unterart der Sondervergütung ihrer Zeile der Anlage SE zu", () => {
    expect(VERGUETUNG_UNTERARTEN.map((u) => [u, ANLAGE_SE_ZEILE[u]])).toEqual([
      ["taetigkeit", 8],
      ["darlehen", 9],
      ["unbeweglich", 10],
      ["beweglich", 10],
      ["rechte", 10],
    ]);
  });

  it("verlangt bei der Sondervergütung eine ihrer Unterarten, erlaubt bei der Ausgabe nur Zinsen und bei der Einnahme keine", () => {
    for (const u of VERGUETUNG_UNTERARTEN) {
      expect(unterartPasst("verguetung", u)).toBe(true);
      expect(unterartPasst("ausgabe", u)).toBe(false);
      expect(unterartPasst("einnahme", u)).toBe(false);
    }
    expect(unterartPasst("verguetung", null)).toBe(false);
    expect(unterartPasst("verguetung", "zinsen")).toBe(false);
    expect(unterartPasst("ausgabe", null)).toBe(true);
    expect(unterartPasst("ausgabe", "zinsen")).toBe(true);
    expect(unterartPasst("einnahme", null)).toBe(true);
    expect(unterartPasst("einnahme", "zinsen")).toBe(false);
  });
});
