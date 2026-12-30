import { describe, expect, it } from "vitest";
import { passtZurZuordnung } from "./-iab-zuordnen.tsx";

/*
 * Welche Anlagen das Formular „IAB zuordnen“ anbietet. Eine Anlage im Bau (#3466) ist noch nicht angeschafft: Ihr Jahr legt erst die
 * Fertigstellung fest, die auch Frist und Grenze prüft. Ihr acquisitionDate ist bis dahin der Tag der ersten Kosten.
 */
const anlage = { id: "a", name: "Spezialanhänger", acquisitionDate: "2026-03-05", openingDate: null, bookedYears: [], construction: null };

describe("IAB zuordnen: Auswahl der Anlagen", () => {
  it("bietet eine Anlage in den drei Jahren nach dem Abzug an, nicht im Abzugsjahr", () => {
    expect(passtZurZuordnung(anlage, 2025, false, 1)).toBe(true);
    expect(passtZurZuordnung(anlage, 2026, false, 1)).toBe(false);
    expect(passtZurZuordnung(anlage, 2022, false, 1)).toBe(false);
  });

  it("bietet eine Anlage im Bau auch im Jahr ihrer ersten Kosten an; das Jahr prüft die Fertigstellung", () => {
    const imBau = { ...anlage, construction: { opening: 0, addition: 1_000_000, closing: 1_000_000 } };
    expect(passtZurZuordnung(imBau, 2026, false, 1)).toBe(true);
    expect(passtZurZuordnung(imBau, 2020, false, 1)).toBe(true);
    // Den Rest prüft der Filter weiter
    expect(passtZurZuordnung({ ...imBau, bookedYears: [2026] }, 2026, false, 1)).toBe(false);
    expect(passtZurZuordnung({ ...imBau, bookedYears: [2026] }, 2026, true, 1)).toBe(true);
  });
});
