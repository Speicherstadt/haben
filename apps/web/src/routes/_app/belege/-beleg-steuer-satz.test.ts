import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import { saetzeDerPositionen } from "./-beleg-positionen.ts";
import { documentFieldErrors, documentFigures } from "./-beleg-pruefung.ts";
import { SteuerSatzHinweis, steuerHinweiseAmBeleg } from "./-beleg-steuer-satz.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

/*
 * Hinweis am Beleg, wenn die ausgewiesene Steuer nicht zu Netto × Satz passt (#2790, Beispiel A aus #2485, Beträge
 * erfunden). Geprüft wird der Weg vom gespeicherten Beleg in den Eingabestand des Formulars, so wie ihn die Seite öffnet:
 * Beträge je Satz, Positionen, Steuer laut Beleg.
 */

type Satz = { taxRate: 1900 | 700 | 0; net: number; tax: number };
/** Fall 1: Gutschrift als eigene Zeile zu 0 % — so ist es richtig */
const fall1 = {
  amounts: [
    { taxRate: 1900, net: 5_139, tax: 976, vorsteuerAnteil: null, originalNet: null, originalTax: null },
    { taxRate: 0, net: -24_000, tax: 0, vorsteuerAnteil: null, originalNet: null, originalTax: null },
  ] as never,
  positionen: [
    { category: "telefon", ownAccountId: null, description: "Grundpreise", taxRate: 1900, net: 5_139, tax: 976, originalNet: null },
    { category: "telefon", ownAccountId: null, description: "Gutschriften", taxRate: 0, net: -24_000, tax: 0, originalNet: null },
  ] as never,
};

/** Fall 2: die Gutschrift steckt im Satz der Hauptleistung, die Steuer laut Rechnung liegt vor */
const fall2 = {
  amounts: [{ taxRate: 1900, net: -18_861, tax: 976, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
  positionen: [{ category: "telefon", ownAccountId: null, description: "", taxRate: 1900, net: -18_861, tax: 976, originalNet: null }] as never,
};

/** Fall 3: wie Fall 2, aber die Steuer aus dem Netto gerechnet */
const fall3 = {
  amounts: [{ taxRate: 1900, net: -18_861, tax: -3_584, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
  positionen: [{ category: "telefon", ownAccountId: null, description: "", taxRate: 1900, net: -18_861, tax: -3_584, originalNet: null }] as never,
};

const felder = {
  supplierName: "Funknetz Mobil GmbH",
  supplierUstId: "",
  supplierContactId: null,
  invoiceNumber: "MF-0815",
  note: "",
  documentDate: "2026-11-04",
  dueDate: "",
  serviceFrom: "",
  serviceTo: "",
  currency: "EUR",
  reverseCharge: null,
  payment: "bank",
  vorsteuerAnteil: "",
  erstattetBezahltes: false,
  teilleistungen13b: false,
  confirmedRate: null,
  exchangeRate: "",
  exchangeRateGeladen: null,
  exchangeRateDate: "",
  assetMethod: "linear",
} as unknown as DocumentFields;

/** Der Beleg, wie ihn die Seite öffnet: Auslesung mit Positionen, Gesamt laut Beleg −178,85 € */
function beleg(betrag: { amounts: Detail["amounts"]; positionen: Detail["positionen"] }, gesamt: string | null) {
  return {
    amounts: betrag.amounts,
    positionen: betrag.positionen,
    document: { vorsteuerAbzug: true, currency: "EUR", reverseCharge: null, extractedBy: "ki", status: "offen", statedGross: -17_885 },
    privatanteilAmBeleg: false,
    kleinunternehmer: false,
    ohneVorsteuerabzug: false,
    lautBeleg: { steuer: {}, zeilen: true },
    gesamt,
  } as unknown as Detail;
}

/**
 * Eingabestand wie useDocumentRows ihn baut: Positionen aus dem Beleg, die Steuer je Satz laut Beleg, wo sie von der
 * gerechneten abweicht (abweichendeSteuer), dazu die Beträge je Satz aus den Positionen.
 */
function stand(betrag: Detail, gesamt: string, gehalten: Set<number> = new Set()) {
  const positionen = positionenAusDetail(betrag.positionen, betrag.amounts, false, "netto");
  const steuerLautBeleg = Object.fromEntries(
    abweichendeSteuer(betrag.positionen, betrag.amounts, false, true).map((a) => [a.taxRate, (a.tax / 100).toFixed(2).replace(".", ",")]),
  );
  const rows = {
    positionen,
    steuerLautBeleg,
    steuerGehalten: { current: gehalten },
    zusatzSaetze: [],
    verworfeneSaetze: [],
    vorsteuerAnteile: {},
    gesamt,
    basis: "netto",
  } as unknown as DocumentRows;
  const figures = documentFigures(felder, rows, betrag, false);
  return { rows, figures, hinweise: steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[] }, false) };
}

describe("Hinweis am Beleg: Steuer gegen Netto × Satz (#2790)", () => {
  it("Fall 1 bleibt still: 19 % mit 9,76 € und 0 % mit −240,00 €", () => {
    const { figures, hinweise } = stand(beleg(fall1, "-178,85"), "-178,85");
    expect(figures.rest).toBe(0);
    expect(hinweise).toEqual([]);
  });

  it("Fall 2 meldet am Beleg: 9,76 € statt 35,84 € auf −188,61 € zu 19 %", () => {
    const { rows, figures, hinweise } = stand(beleg(fall2, "-178,85"), "-178,85");
    // Die Steuer laut Rechnung steht im Eingabestand und weicht von der gerechneten ab
    expect(rows.steuerLautBeleg).toEqual({ 1900: "9,76" });
    expect(saetzeDerPositionen(rows.positionen, rows.steuerLautBeleg, "netto")).toEqual([{ taxRate: 1900, net: -18_861, tax: 976, berechnet: -3_584 }]);
    expect(hinweise).toHaveLength(1);
    expect((hinweise[0] ?? "").replace(/\u00a0/g, " ")).toContain("19 %");
    expect(hinweise[0]).toContain("9,76");
    expect(hinweise[0]).toContain("35,84");
    // Die Summe stimmt bei Fall 2: der Rest zum Gesamt laut Beleg ist 0
    expect(figures.rest).toBe(0);
  });

  it("eine von Haben festgehaltene Steuer gilt nicht als belegt", () => {
    // Beim Basiswechsel legt Haben die eigene Steuer in steuerLautBeleg ab; der Satz steht dann in steuerGehalten. Sie ist
    // gerechnet, nicht ausgewiesen, und darf keinen Hinweis auslösen.
    const { rows, hinweise } = stand(beleg(fall2, "-178,85"), "-178,85", new Set([1900]));
    expect(rows.steuerLautBeleg).toEqual({ 1900: "9,76" });
    expect(hinweise).toEqual([]);
  });

  it("Fall 3 bleibt in der Zeile still, der Rest zum Gesamt laut Beleg meldet 45,60 €", () => {
    const { figures, hinweise } = stand(beleg(fall3, "-178,85"), "-178,85");
    expect(hinweise).toEqual([]);
    expect(figures.rest).toBe(4_560);
    expect(documentFieldErrors(felder, stand(beleg(fall3, "-178,85"), "-178,85").rows, figures).rest).toContain("45,60");
  });

  it("zählt die Positionen eines Satzes für die Toleranz: vier Zeilen mit je eigener Rundung bleiben still", () => {
    // Vier Positionen zu 10,50 € mit je 2,00 € Steuer (1,995 € gerundet): ausgewiesen 8,00 €, aus 42,00 € netto 7,98 €.
    // 2 Cent liegen in der Toleranz von vier Positionen (3 Cent), nicht in der einer einzelnen (1 Cent)
    const position = { category: "buero", ownAccountId: null, description: "Papier", taxRate: 1900, net: 1_050, tax: 200, originalNet: null };
    const vierZeilen = {
      amounts: [{ taxRate: 1900, net: 4_200, tax: 800, vorsteuerAnteil: null, originalNet: null, originalTax: null }] as never,
      positionen: [position, position, position, position] as never,
    };
    const { rows, hinweise } = stand(beleg(vierZeilen, "50,00"), "50,00");
    expect(rows.steuerLautBeleg).toEqual({ 1900: "8,00" });
    expect(hinweise).toEqual([]);
  });

  it("ein gebuchter Beleg bekommt keinen Hinweis", () => {
    const { figures } = stand(beleg(fall2, "-178,85"), "-178,85");
    expect(steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[] }, true)).toEqual([]);
  });

  it("nennt bei einem Beleg in Fremdwährung deren Code statt €", () => {
    const { rows } = stand(beleg(fall2, "-178,85"), "-178,85");
    const figures = documentFigures({ ...felder, currency: "USD" }, rows, beleg(fall2, "-178,85"), false);
    const [hinweis = ""] = steuerHinweiseAmBeleg(figures as unknown as { parsed: Satz[]; foreign: boolean; currencyCode: string }, false);
    expect(hinweis.replace(/\u00a0/g, " ")).toContain("9,76 USD");
    expect(hinweis).not.toContain("€");
  });

  it("das Banner zeigt den Hinweis, ohne Hinweis rendert es nichts", () => {
    const html = renderToStaticMarkup(createElement(SteuerSatzHinweis, { hinweise: ["Steuersatz 19 %: Steuer 9,76 €"] }));
    expect(html).toContain("Steuersatz 19 %");
    expect(renderToStaticMarkup(createElement(SteuerSatzHinweis, { hinweise: [] }))).toBe("");
  });
});
