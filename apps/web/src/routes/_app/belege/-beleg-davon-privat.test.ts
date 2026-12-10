import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnteilZeile } from "./-beleg-davon-privat.tsx";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { aenderePositionen } from "./-beleg-positionen.ts";
import { neuerAnteil, prozentAnzeige } from "./-beleg-privatanteil.ts";
import type { DocumentFormState } from "./-beleg-zustand.ts";

const telefon = { category: "telefon", ownAccountId: null, description: "Tarif Business M", taxRate: 1900, net: 2_940, tax: 559, originalNet: null };

/** Die Unterzeile ohne Browser: welche Beschreibung hängt an welchem Feld (#2623) */
function render(prozent: string, readOnly = false) {
  const [position] = positionenAusDetail([telefon], [], false, "brutto");
  const anteil = neuerAnteil(position!.key, 99, prozent);
  const f = {
    readOnly,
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

// Gebucht (#1975): Telefon 34,99 € brutto, davon 10,00 € privat ergibt keinen ganzen Prozentsatz
const HINWEIS = "Gilt als Betrag, kein ganzer Prozentsatz";

function zeile(readOnly: boolean) {
  const [position] = positionenAusDetail([telefon], [], false, "brutto");
  const positionen = aenderePositionen([position!, neuerAnteil(position!.key, 701, "")], 701, { privatBetrag: "10,00" }, "brutto");
  expect(prozentAnzeige(positionen[0]!, positionen[1]!, "brutto").ganz).toBe(false);
  const f = {
    positionen,
    readOnly,
    basis: "brutto",
    reverseCharge: null,
    foreign: false,
    currencyCode: "EUR",
    error: () => undefined,
    updatePosition: () => {},
  } as unknown as DocumentFormState;
  return renderToStaticMarkup(createElement(AnteilZeile, { f, p: positionen[1]!, nummer: 1, entfernen: () => {} }));
}

describe("Hinweis zum Betrag in „davon privat“", () => {
  it("steht, solange der Beleg bearbeitbar ist", () => {
    expect(zeile(false)).toContain(HINWEIS);
  });

  it("fehlt im gebuchten Beleg, dort rechnet kein Prozentsatz mehr neu", () => {
    const html = zeile(true);
    expect(html).not.toContain(HINWEIS);
    expect(html).not.toContain("-hinweis");
  });

  it("auch der Hinweis des leeren Prozentfelds fehlt im gebuchten Beleg", () => {
    const html = render("", true);
    expect(html).not.toContain("höchstens zwei Nachkommastellen");
    expect(html).not.toContain("-hinweis");
  });
});
