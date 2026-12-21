import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FactRows, MatchSummary } from "./MatchSummary.tsx";

describe("Zeilen im Panel eines Umsatzes", () => {
  it("lassen Angaben ohne Wert weg", () => {
    const html = renderToStaticMarkup(
      createElement(FactRows, {
        rows: [
          ["Datum", "13.11.2026"],
          ["IBAN", null],
          ["Referenz", ""],
          ["Noch offen", false],
        ],
      }),
    );
    expect(html).toBe('<div class="fact-row"><span>Datum</span><span>13.11.2026</span></div>');
  });

  it("stellen Gründe und Folge der Buchung hinter das Fragezeichen am Namen", () => {
    const html = renderToStaticMarkup(
      createElement(MatchSummary, {
        label: "Vorschlag",
        title: "Rechnung 2026-034",
        reasons: ["Betrag stimmt exakt", "Name passt"],
        note: "Bucht Bank an Forderungen.",
      }),
    );
    expect(html).toContain('aria-label="Erklärung zu Vorschlag"');
    expect(html).toContain("Betrag stimmt exakt · Name passt");
    expect(html).toContain("Bucht Bank an Forderungen.");
    expect(html).toContain("<span>Rechnung 2026-034</span>");
  });
});
