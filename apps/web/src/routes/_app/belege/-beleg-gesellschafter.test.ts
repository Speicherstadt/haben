import { describe, expect, it } from "vitest";
import { belegVerlangtGesellschafter } from "./-beleg-gesellschafter.ts";
import { neuePosition, type PositionState } from "./-beleg-positionen.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";

// GbR (#2540): Der Dialog fragt nur dann nach dem Gesellschafter, wenn die Buchung ein Privatkonto berührt. Der Server
// lehnt eine Wahl ohne Privatzeile ab (gbrPartnerForPosting); fragte der Dialog trotzdem, ließe sich der Beleg nicht buchen.

const position = (category: string, betrag: string, key: number): PositionState => ({
  ...neuePosition([], 1900, betrag),
  key,
  category: category as PositionState["category"],
});
const beleg = (positionen: PositionState[], rest: Partial<Parameters<typeof belegVerlangtGesellschafter>[0]> = {}) =>
  belegVerlangtGesellschafter({ gbr: true, payment: "bank", privatanteilAmBeleg: false, positionen, basis: "brutto", ...rest });

describe("Gesellschafter im Dialog „Beleg buchen?“ (GbR)", () => {
  it("fragt bei privat bezahlt, Privatanteil am Beleg, einer Position Privatentnahme und einem Privatanteil mit Betrag", () => {
    const telefon = position("telefon", "119,00", 1);
    expect(beleg([telefon])).toBe(false);
    expect(beleg([telefon], { payment: "privat" })).toBe(true);
    expect(beleg([telefon], { privatanteilAmBeleg: true })).toBe(true);
    expect(beleg([position("privatentnahme", "119,00", 1)])).toBe(true);
    expect(beleg([telefon, neuerAnteil(1, 2, "40", 1900)])).toBe(true);
    // Als Betrag eingegeben und übernommen (fest)
    expect(beleg([telefon, { ...neuerAnteil(1, 2, "", 1900), privatBetrag: "14,00", fest: { net: 1_176, tax: 224 } }])).toBe(true);
  });

  it("fragt nicht, wenn die Unterzeile „davon privat“ keine Entnahme ergibt: Sie wird nicht gespeichert und nicht gebucht", () => {
    // Leere Position mit übernommenem Privatanteil der vorigen (neuePositionenWieVorige): zählt nicht
    expect(beleg([position("telefon", "119,00", 1), position("telefon", "", 2), neuerAnteil(2, 3, "40", 1900)])).toBe(false);
    // Unterzeile ohne Prozentsatz
    expect(beleg([position("telefon", "119,00", 1), neuerAnteil(1, 2, "", 1900)])).toBe(false);
    // 1 % von 0,40 € ergeben gerundet 0 Cent
    expect(beleg([position("telefon", "0,40", 1), neuerAnteil(1, 2, "1", 1900)])).toBe(false);
  });

  it("fragt außerhalb der GbR nie", () => {
    expect(beleg([position("privatentnahme", "119,00", 1)], { gbr: false, payment: "privat" })).toBe(false);
  });
});
