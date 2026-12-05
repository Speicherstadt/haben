import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Angebotssumme } from "./AngebotsPositionen.tsx";

// Angebotssumme unter den Positionen (#358): netto oder brutto wie die Preise, der Hinweis nur mit Wahlpositionen

const text = (props: Parameters<typeof Angebotssumme>[0]) =>
  renderToStaticMarkup(createElement(Angebotssumme, props))
    .replace(/<[^>]+>/g, " ")
    .replace(/\u00a0/g, " ");

describe("Angebotssumme", () => {
  it("nennt netto und den Betrag, ohne Wahlpositionen keinen Hinweis", () => {
    const summe = text({ betrag: 101_200, brutto: false, ohne: false });
    expect(summe).toContain("Angebotssumme (netto)");
    expect(summe).toContain("1.012,00 €");
    expect(summe).not.toContain("zählen nicht mit");
  });

  it("nennt brutto, mit optionalen Positionen oder Alternativen den Hinweis", () => {
    const summe = text({ betrag: 90_000, brutto: true, ohne: true });
    expect(summe).toContain("Angebotssumme (brutto)");
    expect(summe).toContain("900,00 €");
    expect(summe).toContain("Optionale Positionen und Alternativen zählen nicht mit");
  });
});
