import { describe, expect, it } from "vitest";
import { LAUT_BELEG, lautBelegAus, lautBelegGelesen, ohneVerworfeneSaetze } from "./laut-beleg.ts";

describe("Werte laut Beleg aus der Auslesung (#1975)", () => {
  it("hält Gesamt und Steuer je Satz fest und liest sie wieder", () => {
    const gespeichert = {
      [LAUT_BELEG]: lautBelegAus({
        amounts: [
          { taxRate: 1900, tax: 733 },
          { taxRate: 700, tax: 70 },
        ],
        statedGross: 5_673,
      }),
    };
    expect(lautBelegGelesen(JSON.parse(JSON.stringify(gespeichert)))).toEqual({ gesamt: 5_673, steuer: { 1900: 733, 700: 70 }, zeilen: false });
  });

  it("ohne Gesamt auf dem Beleg nur die Steuer", () => {
    expect(lautBelegAus({ amounts: [{ taxRate: 1900, tax: 190 }] })).toEqual({ gesamt: null, steuer: { 1900: 190 }, zeilen: false });
  });

  it("ältere Auslesung oder fremde Form: nichts", () => {
    expect(lautBelegGelesen(null)).toBeNull();
    expect(lautBelegGelesen({ brutto: "45.90" })).toBeNull();
    expect(lautBelegGelesen({ [LAUT_BELEG]: { gesamt: "45,90", steuer: {} } })).toBeNull();
    expect(lautBelegGelesen({ [LAUT_BELEG]: { gesamt: 100, steuer: { 1900: "7,33", x: 1 } } })).toEqual({ gesamt: 100, steuer: {}, zeilen: false });
  });

  it("hält fest, ob Belegzeilen gelesen sind: Deren Beträge sind netto", () => {
    const zeilen = [{ description: "Tarif", taxRate: 1900, net: 2_940 }];
    const gespeichert = { [LAUT_BELEG]: lautBelegAus({ amounts: [{ taxRate: 1900, tax: 559 }], positionen: zeilen }) };
    expect(lautBelegGelesen(JSON.parse(JSON.stringify(gespeichert)))?.zeilen).toBe(true);
    expect(lautBelegAus({ amounts: [{ taxRate: 1900, tax: 559 }], positionen: [] }).zeilen).toBe(false);
  });

  it("verworfene Sätze fallen aus der Auslesung, alles andere bleibt", () => {
    const extraction = { brutto: "45.90", [LAUT_BELEG]: { gesamt: 4_590, steuer: { 1900: 733, 700: 70 }, zeilen: true } };
    expect(ohneVerworfeneSaetze(extraction, [700])).toEqual({ brutto: "45.90", [LAUT_BELEG]: { gesamt: 4_590, steuer: { 1900: 733 }, zeilen: true } });
    expect(ohneVerworfeneSaetze(extraction, [])).toBeNull();
    expect(ohneVerworfeneSaetze(extraction, [0])).toBeNull();
    expect(ohneVerworfeneSaetze(null, [700])).toBeNull();
    expect(ohneVerworfeneSaetze({ brutto: "45.90" }, [700])).toBeNull();
  });
});
