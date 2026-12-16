import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "./Select.tsx";
import { Combobox } from "./Combobox.tsx";
import { FieldIcon } from "./FieldEnd.tsx";

const pencil = createElement(FieldIcon, { key: "pencil", label: "Kontakt bearbeiten", icon: "settings", onClick: () => {} });
const link = createElement(FieldIcon, { key: "link", label: "Kontakt öffnen", icon: "external", onClick: () => {} });

function renderSelect(icons?: ReturnType<typeof createElement>[]) {
  return renderToStaticMarkup(
    createElement(Select, {
      id: "ust",
      value: "b",
      options: [
        { value: "a", label: "Erster" },
        { value: "b", label: "Zweiter" },
      ],
      onChange: () => {},
      ...(icons ? { icons } : {}),
    }),
  );
}

function combobox(icons?: ReturnType<typeof createElement>[]) {
  return renderToStaticMarkup(
    createElement(Combobox<string>, {
      value: "Nordwerk",
      onInput: () => {},
      search: () => ({ hits: [], total: 0 }),
      describe: (item: string) => ({ key: item, label: item }),
      onPick: () => {},
      ...(icons ? { icons } : {}),
    }),
  );
}

describe("Select", () => {
  it("ist ein Knopf nach dem Muster Select-Only Combobox und zeigt den gewählten Eintrag", () => {
    const html = renderSelect();
    expect(html).toMatch(/<button type="button" id="ust" role="combobox" aria-haspopup="listbox" aria-expanded="false"[^>]*class="select-button"/);
    expect(html).toContain('<span class="select-value">Zweiter</span>');
  });
});

describe("Endbereich im Feld", () => {
  it("reserviert in Auswahl und Combobox rechts Platz je Symbol und stellt die Symbole vor den Pfeil", () => {
    for (const html of [renderSelect([pencil, link]), combobox([pencil, link])]) {
      expect(html).toMatch(/^<div class="(select|combobox)" style="--field-icons:2;">/);
      expect(html).toContain('<div class="field-end"><button type="button" class="field-icon" aria-label="Kontakt bearbeiten">');
      expect(html.match(/class="field-icon"/g)).toHaveLength(2);
    }
  });

  it("lässt ohne Symbole nur den Platz für den Pfeil", () => {
    for (const html of [renderSelect(), combobox(), renderSelect([])]) {
      expect(html).not.toContain("--field-icons");
      expect(html).not.toContain("field-end");
    }
  });
});
