import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { positionsFehler } from "../lib/editor-lines.ts";
import { lineState, parseLine, RecurringLineRow } from "./RecurringLines.tsx";

/*
 * Zeile einer Vorlage (#1277): Die Zellen stehen ohne `Field`; jede trägt bei ihrem Fehler selbst `aria-invalid` und zeigt per
 * `aria-describedby` auf ihre eigene Meldung unter der Zeile. Vor dem ersten Speichern ist nichts markiert.
 */

const line = lineState({ description: "", detail: "", quantity: 0, unit: "Psch.", unitPrice: 9500, taxRate: 1900 });

function render(nachDemSpeichern: boolean, removable = false) {
  const fehler = positionsFehler(line);
  return renderToStaticMarkup(
    createElement(() =>
      RecurringLineRow({
        line,
        parsed: parseLine(line, false),
        index: 0,
        special: false,
        amountLabel: "Netto",
        units: [],
        meldung: (feld) => (nachDemSpeichern ? (fehler[feld] ?? undefined) : undefined),
        removable,
        griff: null,
        nummer: "1",
        arbeitskosten: false,
        update: () => undefined,
        remove: () => undefined,
      }),
    ),
  );
}

/** Das Eingabefeld mit diesem aria-label */
const eingabe = (html: string, label: string) => html.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";

describe("RecurringLineRow", () => {
  it("markiert vor dem ersten Speichern nichts", () => {
    const html = render(false);
    expect(html).not.toContain("aria-invalid");
    expect(html).not.toContain("field-error");
  });

  it("markiert nach dem Speichern genau die Felder mit Fehler, jedes mit seiner Meldung", () => {
    const html = render(true);
    const id = (feld: string) => `pos-fehler-${line.key}-${feld}`;
    expect(eingabe(html, "Bezeichnung Position 1")).toContain(`aria-invalid="true"`);
    expect(eingabe(html, "Bezeichnung Position 1")).toContain(`aria-describedby="${id("beschreibung")}"`);
    expect(eingabe(html, "Menge Position 1")).toContain(`aria-invalid="true"`);
    expect(eingabe(html, "Menge Position 1")).toContain(`aria-describedby="${id("menge")}"`);
    expect(eingabe(html, "Einzelpreis Position 1 in Euro")).not.toContain("aria-invalid");
    expect(eingabe(html, "Einzelpreis Position 1 in Euro")).not.toContain("aria-describedby");
    expect(html).toContain(`<span id="${id("beschreibung")}" class="field-error">Trag die Beschreibung ein.</span>`);
    expect(html).toContain(`<span id="${id("menge")}" class="field-error">Trag eine Menge über 0 ein, etwa 2 oder 1,5.</span>`);
    expect(html.indexOf(`<span id="${id("beschreibung")}"`)).toBeLessThan(html.indexOf(`<span id="${id("menge")}"`));
  });

  it("zeigt „Entfernen“ nur, wenn die Position nicht die einzige ist (#2199)", () => {
    expect(render(false)).not.toContain("Position 1 entfernen");
    expect(render(false, true)).toContain(`aria-label="Position 1 entfernen"`);
  });
});

describe("Position zu 0,00 € in der Vorlage (#2430)", () => {
  const vorlage = { description: "Anfahrt", detail: "", quantity: 1000, unit: "Psch.", unitPrice: 0, taxRate: 1900 as const };

  function zeile(unitPrice: number) {
    const l = lineState({ ...vorlage, unitPrice });
    const html = renderToStaticMarkup(
      createElement(() =>
        RecurringLineRow({
          line: l,
          parsed: parseLine(l, false),
          index: 0,
          special: false,
          amountLabel: "Netto",
          units: [],
          meldung: () => undefined,
          removable: false,
          griff: null,
          nummer: "1",
          arbeitskosten: false,
          update: () => undefined,
          remove: () => undefined,
        }),
      ),
    );
    return { l, html };
  }

  it("steht nach dem Öffnen mit 0,00 da, die leere neue Zeile bleibt leer", () => {
    expect(lineState(vorlage).unitPrice).toBe("0,00");
    expect(parseLine(lineState(vorlage), false).valid).toBe(true);
    expect(lineState({ ...vorlage, description: "" }).unitPrice).toBe("");
  });

  it("zeigt unter der Position den Hinweis, der Einzelpreis verweist darauf, ohne Fehler", () => {
    const { l, html } = zeile(0);
    const id = `pos-null-${l.key}`;
    expect(html).toContain(`<p id="${id}" class="line-note small muted">Position zu 0,00 €: So steht sie auf dem Beleg. Fehlt der Preis, trag ihn ein.</p>`);
    expect(eingabe(html, "Einzelpreis Position 1 in Euro")).toContain(`aria-describedby="${id}"`);
    expect(eingabe(html, "Einzelpreis Position 1 in Euro")).not.toContain("aria-invalid");
  });

  it("mit Preis kein Hinweis", () => {
    const { html } = zeile(9500);
    expect(html).not.toContain("pos-null-");
    expect(eingabe(html, "Einzelpreis Position 1 in Euro")).not.toContain("aria-describedby");
  });
});

describe("Beschreibung der Position in der Vorlage wie im Rechnungseditor (#2642)", () => {
  function zeile(detail: string) {
    const l = lineState({ description: "Wartung {monat}", detail, quantity: 1000, unit: "Psch.", unitPrice: 9500, taxRate: 1900 });
    return renderToStaticMarkup(
      createElement(() =>
        RecurringLineRow({
          line: l,
          parsed: parseLine(l, false),
          index: 0,
          special: false,
          amountLabel: "Netto",
          units: [],
          meldung: () => undefined,
          removable: false,
          griff: null,
          nummer: "1",
          arbeitskosten: false,
          update: () => undefined,
          remove: () => undefined,
        }),
      ),
    );
  }

  it("leer steht sie hinter „Beschreibung ergänzen“", () => {
    const html = zeile("");
    expect(html).toContain(`aria-label="Beschreibung ergänzen zu Position 1"`);
    expect(html).not.toContain("<textarea");
  });

  it("mit Inhalt steht das Feld offen, mit Namen und Platzhalter wie im Rechnungseditor", () => {
    const html = zeile("Updates im {monat}");
    const feld = html.match(/<textarea[^>]*>/)?.[0] ?? "";
    expect(feld).toContain(`aria-label="Beschreibung zu Position 1 (optional)"`);
    expect(feld).toContain(`placeholder="Beschreibung zu Position 1"`);
    expect(html).toContain("Updates im {monat}</textarea>");
    expect(html).not.toContain("Beschreibung ergänzen");
  });
});
