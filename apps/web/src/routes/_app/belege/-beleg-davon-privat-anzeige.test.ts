import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnteilZeile } from "./-beleg-davon-privat.tsx";
import { flaecheAendern } from "./-beleg-flaeche.ts";
import { FlaecheZeile } from "./-beleg-flaeche-zeile.tsx";
import { aenderePositionen, type Basis, type PositionState, type SteuerLautBeleg } from "./-beleg-positionen.ts";
import { knopfInhalt } from "./-beleg-positionen-handy.tsx";
import { documentFieldErrors, documentFigures } from "./-beleg-pruefung.ts";
import { detail, erfasst, felder, HAELFTE, oeffne, stand, type Zeile } from "./-beleg-steuer-testhilfe.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

describe("Die Unterzeile zeigt, was gespeichert wird", () => {
  const zustand = (
    positionen: PositionState[],
    steuer: SteuerLautBeleg,
    basis: Basis,
    gebucht: Detail["amounts"] | null = null,
    abrechnung: object | null = null,
  ) => {
    const z = stand(positionen, steuer, basis);
    const zahlen = documentFigures(felder, z, { ...detail(abrechnung), amounts: gebucht ?? [] } as unknown as Detail, gebucht !== null);
    const fehler = documentFieldErrors(felder, z, zahlen);
    const f = { ...felder, ...z, ...zahlen, readOnly: gebucht !== null, error: (feld: string) => fehler[feld] ?? undefined, updatePosition: () => {} };
    return f as unknown as DocumentFormState;
  };
  const zeile = (f: DocumentFormState) => {
    const html = renderToStaticMarkup(createElement(AnteilZeile, { f, p: f.positionen[1]!, nummer: 1, entfernen: () => {} }));
    return { werte: [...html.matchAll(/ value="([^"]*)"/g)].map((m) => m[1]), betrieblich: html.match(/betrieblich ([^<]*)</)?.[1]?.replace(/\s/g, " "), html };
  };

  const auswahl = { categories: [], ownAccounts: [], kostenstellen: [], entnahme: null } as unknown as Detail;

  it("50 % von 140,00 € und 20,00 € Steuer: 80,00 € privat, 80,00 € betrieblich", () => {
    const f = zustand(erfasst(HAELFTE, "brutto"), { 1900: "20,00" }, "brutto");
    expect(zeile(f)).toMatchObject({ werte: ["50", "80,00"], betrieblich: "80,00 €" });
    expect(knopfInhalt(f, auswahl, f.positionen[0]!, f.positionen[1])).toMatchObject({
      privat: expect.stringMatching(/^davon privat 50\s%$/),
      privatBetrag: expect.stringMatching(/^80,00\s€$/),
    });
  });

  it("80,00 € von 160,00 € sind 50 %, auch am Handy", () => {
    const positionen = erfasst(HAELFTE, "brutto");
    const f = zustand(aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "80,00" }, "brutto"), { 1900: "20,00" }, "brutto");
    expect(zeile(f).werte).toEqual(["50", "80,00"]);
    expect(knopfInhalt(f, auswahl, f.positionen[0]!, f.positionen[1]).privat).toMatch(/^davon privat 50\s%$/);
  });

  it("mehr als das Brutto laut Beleg meldet das Betragsfeld", () => {
    const positionen = erfasst(HAELFTE, "brutto");
    const f = zustand(aenderePositionen(positionen, positionen[1]!.key, { privatBetrag: "165,00" }, "brutto"), { 1900: "20,00" }, "brutto");
    expect(zeile(f).html).toMatch(/über 0 und unter 160,00\s€ brutto/);
  });

  it("gebucht und netto steht derselbe Satz da wie im Entwurf", () => {
    // 33,33 % von 100,00 € mit 14,29 € Steuer: 38,09 €
    const zeilen: readonly Zeile[] = [
      ["telefon", 6_667, 953],
      ["privatentnahme", 3_333, 476],
    ];
    const { positionen, steuer, saetze } = oeffne(zeilen, "netto", [{}, { parentId: 1 }]);
    expect(zeile(zustand(positionen, steuer, "netto")).werte).toEqual(["33,33", "33,33"]);
    expect(zeile(zustand(positionen, steuer, "netto", saetze as unknown as Detail["amounts"])).werte).toEqual(["33,33", "33,33"]);
  });

  it("gebuchte Abrechnung über einen Zeitraum: Die Steuer laut Beleg gehört zur Differenz", () => {
    const zeilen: readonly Zeile[] = [
      ["telefon", 8_740, 1_660],
      ["privatentnahme", 1_260, 240],
    ];
    const { positionen } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }]);
    const differenz = [{ taxRate: 1900, net: 840, tax: 160, originalNet: null, originalTax: null }] as unknown as Detail["amounts"];
    const abrechnung = { kostensumme: 11_900, saldo: 1_000, betrag: 1_000, zahlungen: [10_900] };
    const f = zustand(positionen, {}, "brutto", differenz, abrechnung);
    expect(zeile(f)).toMatchObject({ werte: ["12,61", "15,00"], betrieblich: "104,00 €" });
  });

  it.each([true, false])("früher nach der gerechneten Steuer geteilt: betrieblich steht da, was gespeichert ist (gebucht: %s)", (gebucht) => {
    // Je 100,00 € Telefon und Software mit 30,00 € laut Beleg: 50,00 € und 6,83 € betrieblich, 50,00 € und 9,50 € privat
    const zeilen: readonly Zeile[] = [
      ["telefon", 5_000, 683],
      ["privatentnahme", 5_000, 950],
      ["software", 10_000, 1_367],
    ];
    const { positionen, steuer, saetze } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }, {}]);
    const f = zustand(positionen, steuer, "brutto", gebucht ? (saetze as unknown as Detail["amounts"]) : null);
    expect(zeile(f)).toMatchObject({ werte: ["51,15", "59,50"], betrieblich: "56,83 €" });
  });

  it("ein geänderter zweiter Satz ändert daran nichts", () => {
    const zeilen: readonly Zeile[] = [
      ["telefon", 5_000, 683],
      ["privatentnahme", 5_000, 950],
      ["software", 10_000, 1_367],
      ["internet", 2_000, 140, 700],
    ];
    const { positionen, steuer } = oeffne(zeilen, "brutto", [{}, { parentId: 1 }, {}, {}]);
    const neu = aenderePositionen(positionen, positionen[3]!.key, { betrag: "32,10" }, "brutto");
    expect(zeile(zustand(neu, steuer, "brutto"))).toMatchObject({ werte: ["51,15", "59,50"], betrieblich: "56,83 €" });
  });

  it("nach Fläche: die Hälfte von 160,00 €", () => {
    const positionen = erfasst([["miete", 14_000, 2_660, 1900, "50"]], "brutto").map((p) =>
      p.parentKey === null ? p : { ...p, ...flaecheAendern({ business: "20", total: "40" }) },
    );
    const f = zustand(positionen, { 1900: "20,00" }, "brutto");
    const html = renderToStaticMarkup(createElement(FlaecheZeile, { f, p: f.positionen[1]!, nummer: 1, entfernen: () => {} }));
    expect(html).toContain('value="80,00"');
  });
});
