import { describe, expect, it } from "vitest";
import { isPrintable, printableText, unprintableCharacter, withReplacements } from "./printable-text.ts";
import { characterInPdf } from "./typst-compiler.ts";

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

  it("erkennt Text, den PDF/A nicht setzen kann, auch wenn er nur zu lang oder mit Steuerzeichen ist", () => {
    expect(["RV-2026/17 „Büro“", "RE".repeat(50), "a\u0007b", ""].map(isPrintable)).toEqual([true, true, true, true]);
    expect(["RV-7 ✅", "東京"].map(isPrintable)).toEqual([false, false]);
  });

  it("nennt das erste Zeichen, an dem ein PDF scheitert, und lässt durch, was Typst aus anderen Schriften setzt (#4418)", () => {
    expect(unprintableCharacter("RV-2026/17 „Büro“\n★ ☎ ש")).toBeNull();
    expect(unprintableCharacter("RE\u0007 1")).toBe("\u0007");
  });

  it("ersetzt mit □, was die Hausschrift nicht hat, und lässt Unsichtbares weg", () => {
    expect(withReplacements("RE-東\u200e7\u2060\n★ a")).toBe("RE-□7\n□ a");
  });

  it.skipIf(characterInPdf("東"))("ebenso ein chinesisches Zeichen und ein zusammengesetztes Emoji, wo keine Systemschrift sie setzt", () => {
    expect(unprintableCharacter("★ PO-東京")).toBe("東");
    expect(unprintableCharacter("Crew 👩‍🚀 東")).toBe("👩‍🚀");
  });

  it("lässt lange Wörter umbrechen, ohne Zeichen zu verlieren", () => {
    const long = "RE".repeat(50);
    expect(printableText(long)).toContain("​");
    expect(printableText(long).replaceAll("​", "")).toBe(long);
    expect(printableText("RE-2026-000123")).toBe("RE-2026-000123");
  });
});
