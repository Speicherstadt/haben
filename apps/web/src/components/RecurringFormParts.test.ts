import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecurringPreview } from "./RecurringFormParts.tsx";
import { type LineState, newLine, parseLine } from "./RecurringLines.tsx";

describe("Karte „Nächste Rechnung“ an der Vorlage", () => {
  const karte = (line: Partial<LineState>, beleg: Partial<ComponentProps<typeof RecurringPreview>> = {}) =>
    renderToStaticMarkup(
      createElement(RecurringPreview, {
        nextDate: "2026-12-31",
        period: null,
        priceMode: "netto",
        parsed: [parseLine({ ...newLine(undefined), description: "Wartung", ...line }, false)],
        taxTreatment: "regulaer",
        taxNote: "",
        ...beleg,
      }),
    );

  it("zeigt Überschrift und Textzeile mit eingesetzten Platzhaltern, in der Folge des Blatts (#1210)", () => {
    const html = karte({ heading: "Objekt {monat}", detail: "Prüfung {jahr}", textAfter: "*Turnus* {monat} {jahr}" });
    const stellen = ["Objekt Dezember", "Wartung", "Prüfung 2026", "<strong>Turnus</strong> Dezember 2026"].map((text) => html.indexOf(text));
    expect(stellen).not.toContain(-1);
    expect(stellen).toEqual([...stellen].sort((a, b) => a - b));
  });

  it("rechnet die Summe aus den Positionen, ohne ungültige", () => {
    expect(karte({ quantity: "2", unitPrice: "50,00" })).toContain("netto 100,00");
    expect(karte({ quantity: "2", unitPrice: "" })).toContain("netto 0,00");
  });

  it("nennt die Summe netto oder brutto, ohne Umsatzsteuer keins von beiden (#4498)", () => {
    const zeile = { quantity: "2", unitPrice: "50,00" };
    expect(karte(zeile, { priceMode: "brutto" })).toContain("Am 31.12.2026, brutto 100,00\u00a0€");
    // Die Vorlage behält „brutto“, solange sie keine Umsatzsteuer ausweist
    expect(karte(zeile, { priceMode: "brutto", taxTreatment: "reverse_charge" })).toContain("Am 31.12.2026, 100,00\u00a0€");
  });

  it("zeigt ohne sie nur die Position", () => {
    expect(karte({})).toContain("<li>Wartung</li>");
  });
});
