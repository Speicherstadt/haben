import { describe, expect, it } from "vitest";
import { freeLine, freeLineErrors, freeLinesInput } from "./-freie-positionen.tsx";

/* Positionen des freien Lieferscheins (#390): Menge über 0 schon im Browser, sonst fiele die Position beim Festschreiben still weg */

describe("freeLineErrors", () => {
  it("verlangt Bezeichnung und eine Menge über 0, nimmt 0,5", () => {
    const lines = [
      { ...freeLine(), description: "Messgerät MX-200", quantity: "0" },
      { ...freeLine(), description: "  ", quantity: "0,5" },
      { ...freeLine(), description: "Kabel", quantity: "abc" },
    ];
    const errors = freeLineErrors(lines);
    // Ohne Beispiel wie im Rechnungseditor: Das Feld zeigt die Form schon
    expect(errors.m0).toBe("Menge muss eine Zahl über 0 sein.");
    expect(errors.b0).toBeNull();
    expect(errors.b1).toBe("Bezeichnung fehlt.");
    expect(errors.m1).toBeNull();
    expect(errors.m2).toBe("Menge muss eine Zahl über 0 sein.");
    expect(freeLinesInput([lines[1]!])[0]).toMatchObject({ description: "", quantity: 500 });
  });

  it("meldet wie im Rechnungseditor eine leere und eine zu große Menge", () => {
    const errors = freeLineErrors([
      { ...freeLine(), description: "Kabel", quantity: "" },
      { ...freeLine(), description: "Kabel", quantity: "2.000.000" },
    ]);
    expect(errors.m0).toBe("Menge fehlt.");
    expect(errors.m1).toMatch(/^Menge darf höchstens .* sein\.$/);
  });
});
