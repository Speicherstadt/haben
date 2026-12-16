import { describe, expect, it } from "vitest";
import { toggleTextStyle } from "./text-format-edit.ts";

/*
 * Befunde der vierten Prüfrunde zu #2102: Die Vorabprüfung in withSpansMasked hält Sterne vom Beleg fern, die der Parser im
 * echten Text anders läse; ohne Bereich bleibt das Zeichen für die Backticks der Bereiche ein gewöhnliches Zeichen, und ein
 * Knopf macht aus zwei Backticks keinen neuen Bereich.
 */
describe("Knöpfe und Bereiche, vierte Prüfrunde (#2102)", () => {
  it("ändert nichts, wenn der Parser hinter dem ausgeblendeten Bereich einen Pfad läse, den der Bereich beendet (Vorabprüfung)", () => {
    // Ohne die Vorabprüfung: „Wort *`a`*/**“, die Sterne stünden als Text auf dem Beleg
    expect(toggleTextStyle("Wort `a`*/*", 5, 5, "bold")).toBeNull();
  });

  it("zählt ohne Bereich das Zeichen U+E001 nicht zum Wort, wie auf main", () => {
    expect(toggleTextStyle("abcd x", 0, 0, "bold")?.text).toBe("*ab*cd x");
  });

  it("setzt kein leeres Paar zwischen zwei Backticks, das sie zu einem Bereich machte", () => {
    expect(toggleTextStyle("``*", 1, 1, "bold")).toBeNull();
    expect(toggleTextStyle("a `` b", 3, 3, "italic")).toBeNull();
  });
});
