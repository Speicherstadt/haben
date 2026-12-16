import { describe, expect, it } from "vitest";
import { belegBild, formatSaetze, naechster, rechnungBild } from "./dokument-vorschau.ts";

describe("Vorschau in Beleg- und Rechnungsliste (#2253)", () => {
  it("zeigt bei PDF und Bildern die erste Seite, sonst das Symbol", () => {
    expect(belegBild("a", "application/pdf")).toBe("/api/vorschaubild/beleg/a");
    expect(belegBild("a", "image/jpeg")).toBe("/api/beleg/a");
    expect(belegBild("a", "image/heic")).toBeNull();
    expect(belegBild("a", "application/xml")).toBeNull();
  });

  it("hat beim Entwurf einer Rechnung kein Bild", () => {
    expect(rechnungBild("r", null)).toBeNull();
    expect(rechnungBild("r", "2026-1")).toBe("/api/vorschaubild/rechnung/r");
  });

  it("folgt der Reihenfolge der Liste und endet beim letzten Eintrag", () => {
    expect(naechster(["a", "b"], "a")).toBe("b");
    expect(naechster(["a", "b"], "b")).toBeNull();
    expect(naechster(["a", "b"], "fehlt")).toBeNull();
  });

  it("nennt jeden Steuersatz einmal", () => {
    expect(formatSaetze([700, 1900, 700])).toBe("19 % · 7 %");
    expect(formatSaetze([0])).toBe("0 %");
    expect(formatSaetze([])).toBe("–");
  });
});
