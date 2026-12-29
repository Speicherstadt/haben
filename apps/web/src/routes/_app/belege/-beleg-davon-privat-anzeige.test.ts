import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnteilZeile } from "./-beleg-davon-privat.tsx";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { flaecheAendern } from "./-beleg-flaeche.ts";
import { FlaecheZeile } from "./-beleg-flaeche-zeile.tsx";
import { aenderePositionen, type Basis, type PositionState, type SteuerLautBeleg } from "./-beleg-positionen.ts";
import { knopfInhalt } from "./-beleg-positionen-handy.tsx";
import { neuerAnteil } from "./-beleg-privatanteil.ts";
import { documentFieldErrors, documentFigures } from "./-beleg-pruefung.ts";
import { basisWechseln } from "./-beleg-steuer-gehalten.ts";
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
    waehrung: Partial<typeof felder> = {},
  ) => {
    const kopf = { ...felder, ...waehrung };
    const z = stand(positionen, steuer, basis);
    const zahlen = documentFigures(kopf, z, { ...detail(abrechnung), amounts: gebucht ?? [] } as unknown as Detail, gebucht !== null);
    const fehler = documentFieldErrors(kopf, z, zahlen);
    const f = { ...kopf, ...z, ...zahlen, readOnly: gebucht !== null, error: (feld: string) => fehler[feld] ?? undefined, updatePosition: () => {} };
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

  it.each<[string, Basis, boolean]>([
    ["gebucht, brutto", "brutto", true],
    ["gebucht, netto", "netto", true],
    ["als Entwurf", "brutto", false],
  ])("Abrechnung über einen Zeitraum, %s: Die Steuer laut Beleg gehört zur Differenz", (_fall, basis, gebucht) => {
    const zeilen: readonly Zeile[] = [
      ["telefon", 8_740, 1_660],
      ["privatentnahme", 1_260, 240],
    ];
    const { positionen } = oeffne(zeilen, basis, [{}, { parentId: 1 }]);
    const differenz = [{ taxRate: 1900, net: 840, tax: 160, originalNet: null, originalTax: null }] as unknown as Detail["amounts"];
    const abrechnung = { kostensumme: 11_900, saldo: 1_000, betrag: 1_000, zahlungen: [10_900] };
    const f = zustand(positionen, { 1900: "1,60" }, basis, gebucht ? differenz : null, abrechnung);
    expect(zeile(f)).toMatchObject({ werte: ["12,61", basis === "brutto" ? "15,00" : "12,60"], betrieblich: basis === "brutto" ? "104,00 €" : "87,40 €" });
  });

  describe("früher nach der gerechneten Steuer geteilt: betrieblich steht da, was gespeichert ist", () => {
    // Je 100,00 € Telefon und Software mit 30,00 € laut Beleg: 50,00 € und 6,83 € betrieblich, 50,00 € und 9,50 € privat
    const FRUEHER: readonly Zeile[] = [
      ["telefon", 5_000, 683],
      ["privatentnahme", 5_000, 950],
      ["software", 10_000, 1_367],
    ];
    const { positionen, steuer, saetze } = oeffne(FRUEHER, "brutto", [{}, { parentId: 1 }, {}]);
    const software = positionen[2]!;
    const mitAnteil = [...positionen, neuerAnteil(software.key, -99, "50", 1900)];

    it("gebucht", () => {
      expect(zeile(zustand(positionen, steuer, "brutto", saetze as unknown as Detail["amounts"]))).toMatchObject({
        werte: ["51,15", "59,50"],
        betrieblich: "56,83 €",
      });
    });

    it.each<[string, PositionState[], string]>([
      ["unverändert", positionen, "56,83 €"],
      ["mit einer neuen Unterzeile an der Software", mitAnteil, "56,50 €"],
      ["mit der Software als Privatentnahme", aenderePositionen(positionen, software.key, { category: "privatentnahme" }, "brutto", steuer), "55,50 €"],
      ["mit einem geänderten zweiten Satz", [...positionen, ...erfasst([["internet", 3_000, 210, 700, ""]], "brutto")], "56,83 €"],
    ])("%s", (_fall, liste, betrieblich) => {
      const f = zustand(liste, steuer, "brutto");
      expect(zeile(f).betrieblich).toBe(betrieblich);
      const [prozent, privat] = zeile(f).werte;
      const euro = (text: string) => Number(text.replace(",", ".").replace(/[^\d.]/g, ""));
      expect(euro(prozent!)).toBeCloseTo((euro(privat!) / (euro(privat!) + euro(betrieblich))) * 100, 2);
      expect(knopfInhalt(f, auswahl, liste[0]!, liste[1]).privat).toContain(prozent);
    });

    it("nach dem Umschalten auf netto und zurück", () => {
      const netto = basisWechseln(positionen, steuer, "brutto", "netto");
      const steuerNetto = { ...steuer, ...netto.halten };
      const zurueck = basisWechseln(netto.positionen, steuerNetto, "netto", "brutto");
      expect(zeile(zustand(zurueck.positionen, { ...steuerNetto, ...zurueck.halten }, "brutto")).betrieblich).toBe("56,83 €");
    });
  });

  it.each<[string, readonly Zeile[], string, Partial<typeof felder>]>([
    [
      "26,24 € zu 50 % bei § 13b",
      [
        ["software", 1_312, 248],
        ["privatentnahme", 1_312, 250],
        ["telefon", 27_065, 5_143],
        ["privatentnahme", 3_008, 571],
      ],
      "50",
      { reverseCharge: "eu" as never },
    ],
    [
      "27,98 € zu 25 %",
      [
        ["telefon", 2_098, 398],
        ["privatentnahme", 700, 133],
        ["software", 1_208, 229],
        ["privatentnahme", 1_207, 230],
      ],
      "25",
      {},
    ],
  ])("netto geöffnet bleibt der eingegebene Prozentsatz: %s", (_fall, zeilen, prozent, kopf) => {
    const { positionen } = oeffne(zeilen, "netto", [{}, { parentId: 1 }, {}, { parentId: 3 }]);
    const f = zustand(positionen, {}, "netto", null, null, kopf);
    expect(zeile(f).werte[0]).toBe(prozent);
    expect(zeile(f).html).not.toContain("Gilt als Betrag");
  });

  it.each([false, true])("in Fremdwährung geöffnet, ein zweiter Satz geändert: %s: privat und betrieblich ergeben das Brutto der Position", (zweiter) => {
    // Zwei Positionen zu 4,98 und 14,96 USD, je zur Hälfte privat
    const gespeichert = [
      { category: "telefon", net: 191, tax: 36, originalNet: 210, parentId: null },
      { category: "privatentnahme", net: 191, tax: 36, originalNet: 210, parentId: 1 },
      { category: "software", net: 573, tax: 109, originalNet: 631, parentId: null },
      { category: "privatentnahme", net: 573, tax: 109, originalNet: 630, parentId: 3 },
    ].map((p) => ({ ...p, ownAccountId: null, description: "", taxRate: 1900 }));
    const saetze = [{ taxRate: 1900, net: 1_528, tax: 290, originalNet: 1_681, originalTax: 319 }];
    const positionen = positionenAusDetail(gespeichert, saetze, true, "brutto");
    const dazu = zweiter ? erfasst([["internet", 3_000, 210, 700, ""]], "brutto") : [];
    const f = zustand([...positionen, ...dazu], {}, "brutto", null, null, { currency: "USD", exchangeRate: "1,1" });
    expect(positionen[0]!.betrag).toBe("4,98");
    expect(zeile(f)).toMatchObject({ werte: ["50", "2,49"], betrieblich: "2,49 USD" });
  });

  it("in Fremdwährung ergeben privat und betrieblich das Brutto laut Beleg", () => {
    // 10,00 USD laut Beleg auf 163,00 USD: Das Telefon trägt 6,13 USD, je zur Hälfte 53,065 USD
    const positionen = erfasst(
      [
        ["telefon", 10_000, 1_900, 1900, "50"],
        ["software", 6_300, 1_197, 1900, ""],
      ],
      "brutto",
    );
    const f = zustand(positionen, { 1900: "10,00" }, "brutto", null, null, { currency: "USD", exchangeRate: "1,1" });
    expect(zeile(f)).toMatchObject({ werte: ["50", "53,07"], betrieblich: "53,06 USD" });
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
