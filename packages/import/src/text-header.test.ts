import { describe, expect, it } from "vitest";
import { normalizeHeader } from "./text.ts";

describe("normalizeHeader", () => {
  it("entfernt Klammerzusätze, Sonderzeichen und Großschreibung", () => {
    expect(normalizeHeader("Betrag (€)")).toBe("betrag");
    expect(normalizeHeader("Empfänger*in (IBAN)")).toBe("empfängerin");
    expect(normalizeHeader("Wertstellung (Valuta) in EUR")).toBe("wertstellungineur");
  });

  it("läuft bei vielen offenen Klammern ohne schließende Klammer in linearer Zeit", () => {
    const start = performance.now();
    expect(normalizeHeader("(".repeat(50_000))).toBe("");
    expect(performance.now() - start).toBeLessThan(200);
  });
});
