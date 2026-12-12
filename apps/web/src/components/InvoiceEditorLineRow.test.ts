import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyLine, parseLine } from "../lib/editor-lines.ts";
import { EditorLineRow } from "./InvoiceEditorLineRow.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Eine Position im Editor (#358): eine gespeicherte Beschreibung steht ohne Klick da, der Rabatt immer, der Einzelpreis nennt netto/brutto

const render = (patch: Partial<ReturnType<typeof emptyLine>>, grossPrices = false) => {
  const line = { ...emptyLine("Std.", 1900), description: "Beratung", quantity: "1", unitPrice: "100", ...patch };
  const editor = {
    editable: true,
    quote: false,
    currencyCode: "EUR",
    grossPrices,
    amountLabel: "Betrag",
    parsed: [parseLine(line)],
    lines: [line],
    units: [],
    articles: [],
    error: () => null,
    showError: () => false,
    updateLine: () => {},
    markTouched: () => {},
  } as unknown as InvoiceEditorModel;
  return renderToStaticMarkup(createElement(EditorLineRow, { editor, line, index: 0, nummer: "1", alone: true, griff: null }));
};

describe("Position im Editor", () => {
  it("zeigt einen gespeicherten Rabatt als Feld, ohne Knopf", () => {
    const html = render({ discount: "10 %" });
    expect(html).toContain('aria-label="Rabatt Position 1, Prozent oder Betrag"');
    expect(html).toContain('value="10 %"');
    expect(html).not.toContain("Rabatt hinzufügen");
  });

  it("zeigt eine gespeicherte Beschreibung als Feld, ohne Knopf", () => {
    const html = render({ detail: "Leistungsumfang" });
    expect(html).toContain('aria-label="Beschreibung zu Position 1 (optional)"');
    expect(html).not.toContain("Beschreibung ergänzen");
  });

  it("nennt das einzeilige Feld „Bezeichnung Position 1“, nur das Feld darunter „Beschreibung“ (#2643)", () => {
    const html = render({ detail: "Leistungsumfang" });
    expect(html).toContain('aria-label="Bezeichnung Position 1"');
    expect(html).not.toContain('aria-label="Beschreibung Position 1"');
    expect(html).toContain('aria-label="Beschreibung zu Position 1 (optional)"');
  });

  it("zeigt ohne Beschreibung den Knopf und den leeren Rabatt als Feld", () => {
    const html = render({});
    expect(html).toContain("Beschreibung ergänzen");
    expect(html).not.toContain("Beschreibung zu Position 1");
    expect(html).toContain('aria-label="Rabatt Position 1, Prozent oder Betrag"');
    expect(html).not.toContain("Rabatt hinzufügen");
  });

  it("nennt am Einzelpreis netto oder brutto wie der Spaltenkopf", () => {
    expect(render({})).toContain('aria-label="Einzelpreis netto Position 1 in Euro"');
    expect(render({}, true)).toContain('aria-label="Einzelpreis brutto Position 1 in Euro"');
  });

  it("rechnet den Betrag in der Währung des Belegs (#2063)", () => {
    const line = { ...emptyLine("Std.", 1900), description: "Beratung", quantity: "1", unitPrice: "4800" };
    const editor = {
      editable: true,
      quote: true,
      currencyCode: "CHF",
      grossPrices: false,
      amountLabel: "Betrag",
      parsed: [parseLine(line)],
      lines: [line],
      units: [],
      articles: [],
      error: () => null,
      showError: () => false,
      updateLine: () => {},
      markTouched: () => {},
    } as unknown as InvoiceEditorModel;
    const html = renderToStaticMarkup(createElement(EditorLineRow, { editor, line, index: 0, nummer: "1", alone: true, griff: null }));
    expect(html).toContain("4.800,00\u00a0CHF");
    expect(html).toContain('aria-label="Einzelpreis netto Position 1 in CHF"');
  });
});
