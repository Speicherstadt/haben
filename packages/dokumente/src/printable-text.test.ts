import { describe, expect, it } from "vitest";
import { isPrintable, printableText, unprintableCharacter } from "./printable-text.ts";

describe("Text für PDF/A (#3363)", () => {
  it("lässt übliche Zeichen stehen, auch mit Akzent, kyrillisch und griechisch", () => {
    for (const text of ["Größe: 5 € · „Büro“ – 19 %", "Škoda, Łódź, İstanbul", "Привет", "Αθήνα"]) expect(printableText(text)).toBe(text);
    // Zerlegt gespeicherter Umlaut, etwa aus einem Dateinamen von macOS
    expect(printableText("Büro")).toBe("Büro");
  });

  it("ersetzt jedes Zeichen ohne Glyphe durch eines, auch zusammengesetzte Emojis, und Steuerzeichen durch Leerraum", () => {
    expect(printableText("Markt 🎄 👨‍👩‍👧 ✅")).toBe("Markt □ □ □");
    expect(printableText("東京 Shop")).toBe("□□ Shop");
    expect(printableText("a\u0007b")).toBe("a b");
  });

  it("erkennt Text, den PDF/A nicht setzen kann, nicht aber nur zu langen oder umbrochenen", () => {
    expect(["RV-2026/17 „Büro“", "RE".repeat(50), "a\tb\nc", ""].map(isPrintable)).toEqual([true, true, true, true]);
    // Anders als printableText macht ein Beleg aus einem Steuerzeichen kein Leerzeichen, das PDF scheitert daran
    expect(["RV-7 ✅", "東京", "a\u0007b"].map(isPrintable)).toEqual([false, false, false]);
  });

  it("nennt das erste Zeichen, das kein mitgelieferter Font setzt, auch ein zusammengesetztes (#4418)", () => {
    expect(["PO-東京", "🎄 Markt", "Team 👨‍👩‍👧", "a\u0007b"].map(unprintableCharacter)).toEqual(["東", "🎄", "👨‍👩‍👧", "\u0007"]);
    // Die Hausschrift hat diese Zeichen nicht, Typst nimmt sie aus einer anderen mitgelieferten; unsichtbare stören nicht
    for (const text of ["★ ☎ ✔", "שלום", "PO\u200b-1\u200e", "a\tb\nc", ""]) expect(unprintableCharacter(text)).toBeNull();
  });

  it("prüft auch einen langen Text außerhalb der Hausschrift, ohne den Server aufzuhalten", () => {
    // Je Buchstabe eine eigene Probe dauerte hier eine halbe Minute; die Zeitgrenze des Tests sind 5 Sekunden
    expect(isPrintable("שלום עולם ".repeat(2000))).toBe(true);
  });

  it("lässt lange Wörter umbrechen, ohne Zeichen zu verlieren", () => {
    const long = "RE".repeat(50);
    expect(printableText(long)).toContain("​");
    expect(printableText(long).replaceAll("​", "")).toBe(long);
    expect(printableText("RE-2026-000123")).toBe("RE-2026-000123");
  });
});
