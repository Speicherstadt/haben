import { describe, expect, it } from "vitest";
import type { TextStyle } from "./text-format.ts";
import { toggleTextStyle } from "./text-format-edit.ts";

/** Schreibweise wie im Feld: [ und ] markieren die Auswahl */
function auswahl(mitKlammern: string) {
  const start = mitKlammern.indexOf("[");
  const end = mitKlammern.indexOf("]") - 1;
  return { text: mitKlammern.replace("[", "").replace("]", ""), start, end };
}

describe("Leeres Paar in einem Text mit Bereich in Backticks (#2102, TDD-Review)", () => {
  it("setzt ohne Wort unter dem Cursor ein leeres Paar, auch wenn anderswo im Text ein Bereich steht", () => {
    // Ohne Bereich: "Feld a und " -> "Feld a und **"
    expect(toggleTextStyle("Feld a und ", 11, 11, "bold")).toEqual({ text: "Feld a und **", start: 12, end: 12 });
    expect(toggleTextStyle("Feld `a` und ", 13, 13, "bold")).toEqual({ text: "Feld `a` und **", start: 14, end: 14 });
    expect(toggleTextStyle("\nPfad `C:\\x\\`", 0, 0, "italic")).toEqual({ text: "__\nPfad `C:\\x\\`", start: 1, end: 1 });
  });

  it("nimmt das leere Paar neben einem Bereich auch wieder zurück", () => {
    expect(toggleTextStyle("`a` **", 5, 5, "bold")).toEqual({ text: "`a` ", start: 4, end: 4 });
  });
});

describe("Rundweg, wenn ein Bereich direkt an der Auszeichnung eines Nachbarworts steht (#2102, TDD-Review)", () => {
  function rundweg(mitKlammern: string, style: TextStyle, erwartet: string) {
    const { text, start, end } = auswahl(mitKlammern);
    const an = toggleTextStyle(text, start, end, style);
    expect(an?.text, mitKlammern).toBe(erwartet);
    const aus = toggleTextStyle(an!.text, an!.start, an!.end, style);
    expect(aus?.text, `${mitKlammern} zurück`).toBe(text);
  }

  it("nimmt die Auszeichnung des Bereichs zurück, statt sie dem Nachbarwort zu geben", () => {
    rundweg("[`x`]*b*", "italic", "_`x`_*b*");
    rundweg("[`x`]_b_", "bold", "*`x`*_b_");
    rundweg("*b*[`x`]", "italic", "*b*_`x`_");
  });

  it("schaltet einen ausgezeichneten Bereich neben einem ausgezeichneten Wort direkt um", () => {
    // Wie mit Klammern statt Backticks: toggle("_[(x)]_*b*", "italic") ergibt "(x)*b*"
    expect(toggleTextStyle("_`x`_*b*", 1, 4, "italic")?.text).toBe("`x`*b*");
  });
});
