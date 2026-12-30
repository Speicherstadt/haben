import type { Prozent } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnteilZeile } from "./-beleg-davon-privat.tsx";
import { type DocumentRows, useDocumentRows } from "./-beleg-felder.ts";
import { knopfInhalt } from "./-beleg-positionen-handy.tsx";
import { documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { felder } from "./-beleg-steuer-testhilfe.ts";
import { InputTaxPreview } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// Festgeschriebene Belege aus der Zeit vor den Positionen (#1975) tragen den Privatanteil als Prozentsatz am Beleg, ohne
// Zeile daneben. Das Formular zeigt ihn trotzdem als „davon privat“ (#4504), und die Vorschau zieht ihn nur einmal ab.

interface Satz {
  taxRate: number;
  net: number;
  tax: number;
  originalNet?: number;
  originalTax?: number;
}

interface Zeile {
  category: string;
  taxRate: number;
  net: number;
  tax: number;
  parentId?: number;
}

/**
 * Ein Beleg, geöffnet wie im Formular. Ohne `gespeichert` hat er eine Position je Satz, wie der Server einen Altbeleg liest
 * (altbestand)
 */
function oeffne(
  privateShare: Prozent,
  betraege: readonly Satz[],
  beleg: { category?: string; currency?: string; reverseCharge?: "eu"; status?: string; gespeichert?: readonly Zeile[] } = {},
) {
  const { category = "telefon", currency = "EUR", reverseCharge = null, status = "gebucht", gespeichert } = beleg;
  const amounts = betraege.map((a) => ({ originalNet: null, originalTax: null, vorsteuerAnteil: null, ...a }));
  const zeilen = gespeichert ?? amounts.map(({ taxRate, net, tax }) => ({ category, taxRate, net, tax }));
  const positionen = zeilen.map((z) => ({ ownAccountId: null, description: "", originalNet: null, parentId: null, ...z }));
  const data = {
    document: { ...{ vorsteuerAbzug: true, currency, reverseCharge, status }, ...{ abrechnung: null, statedGross: null, extractedBy: null, privateShare } },
    ...{ amounts, positionen, privatanteilAmBeleg: privateShare !== 0, categories: [], ownAccounts: [], kostenstellen: [], entnahme: null },
    ...{ issues: [], lautBeleg: null },
    ...{ kleinunternehmer: false, kleinunternehmerStand: { aenderungen: [], aktuell: false }, ohneVorsteuerabzug: false },
  } as unknown as Detail;
  const kopf = { ...felder, currency, reverseCharge, exchangeRate: currency === "EUR" ? "" : "2,0000" } as typeof felder;
  const gebucht = status === "gebucht";
  const stand = belegzeilen(data);
  const zahlen = documentFigures(kopf, stand, data, gebucht);
  const fehler = documentFieldErrors(kopf, stand, zahlen);
  const f = { ...kopf, ...stand, ...zahlen, locked: gebucht, readOnly: gebucht, error: (feld: string) => fehler[feld] ?? undefined, touch: () => () => {} };
  return { f: f as unknown as DocumentFormState, data, eingabe: () => documentInput(kopf, stand, zahlen) };
}

/** Der Anfangszustand der Positionen, wie das Formular ihn aus den Daten des Servers baut */
function belegzeilen(data: Detail): DocumentRows {
  const gelesen: DocumentRows[] = [];
  renderToStaticMarkup(createElement(Probe, { data, lies: (zeilen) => gelesen.push(zeilen) }));
  return gelesen[0]!;
}

function Probe({ data, lies }: { data: Detail; lies: (zeilen: DocumentRows) => void }) {
  lies(useDocumentRows(data, false));
  return null;
}

const text = (html: string) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");

/** Jede Unterzeile „davon privat“: Prozent, Entnahme und was betrieblich bleibt */
const unterzeilen = (f: DocumentFormState) =>
  f.positionen
    .filter((p) => p.parentKey !== null)
    .map((p) => {
      const html = renderToStaticMarkup(createElement(AnteilZeile, { f, p, nummer: 1, entfernen: () => {} }));
      return [...[...html.matchAll(/ value="([^"]*)"/g)].map((m) => m[1]), text(html).match(/betrieblich (-?[\d.,]+ (?:€|USD))/)?.[1]];
    });

const vorschau = (f: DocumentFormState) => text(renderToStaticMarkup(createElement(InputTaxPreview, { f }))).match(/Abziehbare Vorsteuer (?!in).*$/)?.[0];

describe("Privatanteil am gebuchten Altbeleg (#4504)", () => {
  it("steht als „davon privat“ mit Prozentsatz und Betrag unter der Position, gerundet wie gebucht", () => {
    // 10,02 € + 1,90 € zu 25 %: gebucht sind 2,51 € + 0,48 € Entnahme, vom Brutto gerechnet wären es 2,98 €
    const { f, data } = oeffne(25, [{ taxRate: 1900, net: 1_002, tax: 190 }]);
    expect(unterzeilen(f)).toEqual([["25", "2,99", "8,93 €"]]);
    expect(knopfInhalt(f, data, f.positionen[0]!, f.positionen[1])).toMatchObject({
      privat: expect.stringMatching(/^davon privat 25\s%$/),
      privatBetrag: expect.stringMatching(/^2,99\s€$/),
    });
  });

  it("zählt in der Vorschau nur einmal, mit dem Prozentsatz", () => {
    const { f } = oeffne(25, [{ taxRate: 1900, net: 1_002, tax: 190 }]);
    expect(f.gross).toBe(1_192);
    expect(vorschau(f)).toBe("Abziehbare Vorsteuer 1,42 € · Nicht abziehbare Steuer 0,00 € · Aufwand 7,51 € (nach 25 % Privatanteil).");
  });

  it("steht bei zwei Steuersätzen unter jeder Position", () => {
    const { f } = oeffne(40, [
      { taxRate: 1900, net: 10_000, tax: 1_900 },
      { taxRate: 700, net: 5_000, tax: 350 },
    ]);
    expect(unterzeilen(f)).toEqual([
      ["40", "47,60", "71,40 €"],
      ["40", "21,40", "32,10 €"],
    ]);
  });

  it("steht bei § 13b netto, ohne die selbst geschuldete Steuer", () => {
    const { f } = oeffne(25, [{ taxRate: 1900, net: 10_000, tax: 1_900 }], { reverseCharge: "eu" });
    expect(unterzeilen(f)).toEqual([["25", "25,00", "75,00 €"]]);
  });

  it("steht in Fremdwährung in Belegwährung, die Vorschau bleibt in Euro", () => {
    const { f } = oeffne(25, [{ taxRate: 1900, net: 5_000, tax: 950, originalNet: 10_000, originalTax: 1_900 }], { currency: "USD" });
    expect(unterzeilen(f)).toEqual([["25", "29,75", "89,25 USD"]]);
    expect(vorschau(f)).toContain("Aufwand 37,50 € (nach 25 % Privatanteil)");
  });

  it("nennt auch 100 %, dann bleibt nichts betrieblich", () => {
    const { f } = oeffne(100, [{ taxRate: 1900, net: 10_000, tax: 1_900 }]);
    expect(unterzeilen(f)).toEqual([["100", "119,00", "0,00 €"]]);
  });

  it("fehlt ohne Privatanteil und an einer Privatentnahme", () => {
    expect(unterzeilen(oeffne(0, [{ taxRate: 1900, net: 10_000, tax: 1_900 }]).f)).toEqual([]);
    expect(unterzeilen(oeffne(25, [{ taxRate: 1900, net: 10_000, tax: 1_900 }], { category: "privatentnahme" }).f)).toEqual([]);
  });

  it("lässt neuere gebuchte Belege, wie sie sind: Ihre gespeicherte Entnahme zählt, ohne Prozentsatz in der Vorschau", () => {
    const gespeichert = [
      { category: "telefon", taxRate: 1900, net: 7_500, tax: 1_425 },
      { category: "privatentnahme", taxRate: 1900, net: 2_500, tax: 475, parentId: 1 },
    ];
    const { f } = oeffne(0, [{ taxRate: 1900, net: 10_000, tax: 1_900 }], { gespeichert });
    expect(unterzeilen(f)).toEqual([["25", "29,75", "89,25 €"]]);
    expect(vorschau(f)).toBe("Abziehbare Vorsteuer 14,25 € · Nicht abziehbare Steuer 0,00 € · Aufwand 75,00 € (nach Privatanteil).");
  });

  it("ändert einen offenen Entwurf nicht: Der Prozentsatz neben seinen Positionen wird beim Speichern keine Entnahme", () => {
    // Die Umstellung auf Positionen ließ solche Entwürfe stehen (0352_belege_positionen.sql)
    const { f, eingabe } = oeffne(
      25,
      [
        { taxRate: 1900, net: 10_000, tax: 1_900 },
        { taxRate: 700, net: 5_000, tax: 350 },
      ],
      { status: "neu" },
    );
    expect(unterzeilen(f)).toEqual([]);
    expect(eingabe().positions).toMatchObject([
      { category: "telefon", net: 10_000 },
      { category: "telefon", net: 5_000 },
    ]);
  });
});
