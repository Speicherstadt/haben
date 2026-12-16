import { describe, expect, it } from "vitest";
import { plainFormattedText, type TextStyle } from "./text-format.ts";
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

describe("Backticks ohne Gegenstück neben einem Bereich (#2102, TDD-Review Runde 2)", () => {
  it("zeichnet ein Wort aus, wenn um einen Bereich zwei einzelne Backticks stehen", () => {
    // Ohne den zweiten einzelnen Backtick klappt es: "Das Zeichen ` heißt Gravis, `code` ist *Code*."
    rundweg("Das Zeichen ` heißt Gravis, `code` ist [Code], und ` auch.", "bold", "Das Zeichen ` heißt Gravis, `code` ist *Code*, und ` auch.");
    rundweg("Taste ` (Gravis), `Strg` und ` [hier]", "italic", "Taste ` (Gravis), `Strg` und ` _hier_");
  });
});

describe("Gegenproben zu withSpansMasked (#2102, TDD-Review Runde 2)", () => {
  /** Ein Knopf ändert nur die Auszeichnung: Der gelesene Text bleibt gleich, oder der Knopf ändert nichts (null) */
  function liestGleich(mitKlammern: string, style: TextStyle) {
    const { text, start, end } = auswahl(mitKlammern);
    expect(plainFormattedText(toggleTextStyle(text, start, end, style)?.text ?? text), mitKlammern).toBe(plainFormattedText(text));
  }

  it("verliert keinen Backtick um einen Bereich zwischen einzelnen Backticks", () => {
    liestGleich("Taste `(`[Strg]`)` drücken", "bold");
    liestGleich("Mit `-`[a]`-` hier", "bold");
  });

  it("setzt kein Zeichen, das im echten Text anders gelesen wird als im ausgeblendeten (Schlussprüfung)", () => {
    liestGleich("Pfad [`C:`\\] hier", "italic");
  });
});
