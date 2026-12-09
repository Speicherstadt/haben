import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnteilZeile } from "./-beleg-davon-privat.tsx";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";

const telefon = { category: "telefon", ownAccountId: null, description: "Tarif Business M", taxRate: 1900, net: 2_940, tax: 559, originalNet: null };

/** Die Unterzeile ohne Browser: welche Beschreibung hängt an welchem Feld (#2623) */
function render(prozent: string) {
  const [position] = positionenAusDetail([telefon], [], false, "brutto");
  const anteil = neuerAnteil(position!.key, 99, prozent);
  const f = {
    readOnly: false,
    error: () => undefined,
    updatePosition: () => {},
    positionen: [position!, anteil],
    reverseCharge: null,
    basis: "brutto",
    foreign: false,
    currencyCode: "EUR",
  } as never;
  return renderToStaticMarkup(createElement(AnteilZeile, { f, p: anteil, nummer: 1, entfernen: () => {} }));
}

const beschreibung = (html: string, label: RegExp) => {
  const feld = [...html.matchAll(/<input[^>]*>/g)].map((m) => m[0]).find((t) => label.test(t));
  return feld?.match(/aria-describedby="([^"]*)"/)?.[1] ?? null;
};

describe("Davon privat: Hinweise an den Feldern (#2623)", () => {
  it("der Hinweis des leeren Prozentfelds beschreibt nur das Prozentfeld, nicht den Betrag", () => {
    const html = render("");
    expect(html).toContain("Der private Anteil mit höchstens zwei Nachkommastellen, etwa 81,63.");
    expect(beschreibung(html, /in Prozent/)).toBe("position-privat-99-feld-hinweis");
    expect(beschreibung(html, /brutto in Euro/)).toBeNull();
  });

  it("ein gefülltes Prozentfeld hat keinen Hinweis und kein title", () => {
    const html = render("40");
    expect(html).not.toContain("höchstens zwei Nachkommastellen");
    expect(html).not.toContain("title=");
  });

  it("das Prozentfeld bringt am Handy eine Tastatur mit Komma", () => {
    const feld = [...render("").matchAll(/<input[^>]*>/g)].map((m) => m[0]).find((t) => /in Prozent/.test(t));
    expect(feld).toContain('inputmode="decimal"');
  });
});
