import { describe, expect, it } from "vitest";
import { dienstwagenBestandteile, dienstwagenImMonat, dienstwagenSachbezug, dienstwagenUngueltig, sachbezugKfzAus } from "./dienstwagen.ts";
import type { LohnDienstwagen } from "./typen.ts";

/** Monatswerte nach § 8 Abs. 2 Sätze 2 und 3 EStG und R 8.1 Abs. 9 Nr. 1 LStR, von Hand gerechnet */

const WAGEN: LohnDienstwagen = { listenpreis: 50_000_00, antrieb: "verbrenner", entfernungKm: 0, ab: "2026-01-01", bis: null };

describe("dienstwagenSachbezug", () => {
  it("1 % des Listenpreises, ohne Fahrten zur ersten Tätigkeitsstätte nichts weiter", () => {
    expect(dienstwagenSachbezug(WAGEN)).toEqual({ privat: 500_00, fahrten: 0 });
  });

  it("rundet den Listenpreis auf volle 100 € ab (R 8.1 Abs. 9 Nr. 1 Satz 6 LStR)", () => {
    // 45.678,90 € → 45.600 €, davon 1 % = 456 €
    expect(dienstwagenSachbezug({ ...WAGEN, listenpreis: 45_678_90 }).privat).toBe(456_00);
  });

  it("0,03 % des abgerundeten Listenpreises je Entfernungskilometer", () => {
    // 45.600 € × 0,03 % = 13,68 € je Kilometer, mal 17 km = 232,56 €
    expect(dienstwagenSachbezug({ ...WAGEN, listenpreis: 45_678_90, entfernungKm: 17 })).toEqual({ privat: 456_00, fahrten: 232_56 });
  });
});

describe("dienstwagenUngueltig", () => {
  it("nimmt den Listenpreis ab 100 €: darunter bliebe abgerundet ein Sachbezug von 0,00 €", () => {
    expect(dienstwagenUngueltig({ ...WAGEN, listenpreis: 99_99 })).toBe("Der Listenpreis des Dienstwagens muss ein Betrag in Cent ab 100 € sein");
    expect(dienstwagenUngueltig({ ...WAGEN, listenpreis: 100_00 })).toBeNull();
    expect(dienstwagenSachbezug({ ...WAGEN, listenpreis: 100_00 }).privat).toBe(1_00);
  });
});

describe("sachbezugKfzAus", () => {
  it("zählt die Bezüge des Dienstwagens zusammen, nicht den Barlohn", () => {
    const gehalt = {
      bezeichnung: "Geschäftsführergehalt",
      betrag: 5500_00,
      laufend: true,
      steuerpflichtig: true,
      pauschalBesteuert: false,
      svPflichtig: false,
      gesamtbrutto: true,
    };
    const bezuege = [gehalt, ...dienstwagenBestandteile({ ...WAGEN, listenpreis: 45_678_90, entfernungKm: 17 })];
    expect(sachbezugKfzAus(bezuege)).toBe(456_00 + 232_56);
    // Abrechnungen aus der Zeit vor dem Dienstwagen haben das Kennzeichen nicht
    expect(sachbezugKfzAus([gehalt])).toBe(0);
  });
});

describe("dienstwagenImMonat", () => {
  const oktober = { erster: "2026-10-01", letzter: "2026-10-31" };

  it("angefangene Monate zählen voll (R 8.1 Abs. 9 Nr. 1 Satz 4 LStR)", () => {
    expect(dienstwagenImMonat({ ...WAGEN, ab: "2026-10-31" }, oktober)).not.toBeNull();
    expect(dienstwagenImMonat({ ...WAGEN, bis: "2026-10-01" }, oktober)).not.toBeNull();
  });

  it("vor dem Beginn, nach dem Ende und ohne Dienstwagen keiner", () => {
    expect(dienstwagenImMonat({ ...WAGEN, ab: "2026-11-01" }, oktober)).toBeNull();
    expect(dienstwagenImMonat({ ...WAGEN, bis: "2026-09-30" }, oktober)).toBeNull();
    expect(dienstwagenImMonat(null, oktober)).toBeNull();
    expect(dienstwagenImMonat(undefined, oktober)).toBeNull();
  });
});
