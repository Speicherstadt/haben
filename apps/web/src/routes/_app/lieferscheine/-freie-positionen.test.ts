import { describe, expect, it } from "vitest";
import { freieZeile, freieZeilenFehler, freieZeilenInput } from "./-freie-positionen.tsx";

/* Positionen des freien Lieferscheins (#390): Menge über 0 schon im Browser, sonst fiele die Position beim Festschreiben still weg */

describe("freieZeilenFehler", () => {
  it("verlangt Bezeichnung und eine Menge über 0, nimmt 0,5", () => {
    const lines = [
      { ...freieZeile(), description: "Messgerät MX-200", quantity: "0" },
      { ...freieZeile(), description: "  ", quantity: "0,5" },
      { ...freieZeile(), description: "Kabel", quantity: "abc" },
    ];
    const fehler = freieZeilenFehler(lines);
    // Ohne Beispiel wie im Rechnungseditor: Das Feld zeigt die Form schon
    expect(fehler.m0).toBe("Menge muss eine Zahl über 0 sein.");
    expect(fehler.b0).toBeNull();
    expect(fehler.b1).toBe("Bezeichnung fehlt.");
    expect(fehler.m1).toBeNull();
    expect(fehler.m2).toBe("Menge muss eine Zahl über 0 sein.");
    expect(freieZeilenInput([lines[1]!])[0]).toMatchObject({ description: "", quantity: 500 });
  });

  it("meldet wie im Rechnungseditor eine leere und eine zu große Menge", () => {
    const fehler = freieZeilenFehler([
      { ...freieZeile(), description: "Kabel", quantity: "" },
      { ...freieZeile(), description: "Kabel", quantity: "2.000.000" },
    ]);
    expect(fehler.m0).toBe("Menge fehlt.");
    expect(fehler.m1).toMatch(/^Menge darf höchstens .* sein\.$/);
  });
});
