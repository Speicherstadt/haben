import { describe, expect, it } from "vitest";
import type { TextStyle } from "./text-format.ts";
import { toggleTextStyle } from "./text-format-edit.ts";

/** Schreibweise wie im Feld: [ und ] markieren die Auswahl */
function auswahl(mitKlammern: string) {
  const start = mitKlammern.indexOf("[");
  const end = mitKlammern.indexOf("]") - 1;
  return { text: mitKlammern.replace("[", "").replace("]", ""), start, end };
}

function rundweg(mitKlammern: string, style: TextStyle, erwartet: string) {
  const { text, start, end } = auswahl(mitKlammern);
  const an = toggleTextStyle(text, start, end, style);
  expect(an?.text, mitKlammern).toBe(erwartet);
  expect(toggleTextStyle(an!.text, an!.start, an!.end, style)?.text, `${mitKlammern} zurück`).toBe(text);
}

describe("Text ohne Bereich in Backticks läuft wie ohne Ausblenden (#2102, TDD-Review Runde 3)", () => {
  it("zeichnet ein Wort aus, auch wenn der Text ein Zeichen aus dem privaten Bereich enthält", () => {
    // U+E002 kommt etwa aus Symbolschriften beim Kopieren aus PDFs; auf main und 3bba1ab6 geht es
    rundweg("Symbol  und [Wort]", "bold", "Symbol  und *Wort*");
    // U+A66E: schon auf 3bba1ab6 null, auf main nicht
    rundweg("Zeichen ꙮ und [Wort]", "italic", "Zeichen ꙮ und _Wort_");
  });
});
