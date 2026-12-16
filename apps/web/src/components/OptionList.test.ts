import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type OptionGroup, OptionList } from "./OptionList.tsx";
import { InSheet, OptionSheet } from "./OptionSheet.tsx";

function render(groups: OptionGroup[], extra: Partial<Parameters<typeof OptionList>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(OptionList, { id: "l", label: "Umsatzsteuer Einträge", groups, active: 1, onSelect: () => {}, onOutOfView: () => {}, ...extra }),
  );
}

describe("OptionList", () => {
  it("zeichnet Einträge ohne Beschreibung wie bisher in der Combobox: die Zeile ist die Option, ihr Text der Name; aria-selected trägt der aktive Eintrag (APG), der gewählte die Klasse selected", () => {
    const html = render([
      {
        key: "g",
        items: [
          { key: "a", label: "Nordwerk", meta: "Hamburg", selected: true },
          { key: "b", label: "Rheinpixel" },
        ],
      },
    ]);
    expect(html).toContain(
      '<div id="l-0" role="option" tabindex="-1" aria-selected="false" class="combobox-option selected"><span>Nordwerk</span><span class="combobox-meta">Hamburg</span></div>',
    );
    expect(html).toContain('<div id="l-1" role="option" tabindex="-1" aria-selected="true" class="combobox-option active"><span>Rheinpixel</span></div>');
    expect(html).not.toContain('role="group"');
  });

  it("nennt Gruppen mit ihrer Überschrift und zählt die Zeilen über die Gruppen hinweg", () => {
    const html = render([
      { key: "domestic", title: "Inland", items: [{ key: "a", label: "Regulär" }] },
      { key: "eu", title: "EU", items: [{ key: "b", label: "Reverse Charge" }] },
    ]);
    expect(html).toContain(
      '<div role="group" aria-labelledby="l-domestic" class="option-list-group"><div id="l-domestic" role="presentation" class="option-list-title">Inland</div>',
    );
    expect(html).toContain('id="l-1" role="option"');
    expect(html).toMatch(/aria-labelledby="l-eu"[^>]*>.*Reverse Charge/);
  });

  it("hält Beschreibung und Grund aus dem Namen und verbindet sie per aria-describedby", () => {
    const html = render([
      { key: "g", items: [{ key: "smallBusiness", label: "Kleinunternehmer", description: "Ohne Umsatzsteuer.", disabledReason: "Nur mit der Regelung." }] },
    ]);
    expect(html).toContain(
      '<div role="none" class="combobox-option disabled"><div id="l-0" role="option" tabindex="-1" aria-selected="false" aria-disabled="true" aria-describedby="l-0-description l-0-reason" class="option-list-name"><span>Kleinunternehmer</span></div>',
    );
    expect(html).toContain('<span id="l-0-description" class="option-list-description">Ohne Umsatzsteuer.</span>');
    expect(html).toContain('<span id="l-0-reason" class="option-list-reason"><span class="option-list-reason-icon"><svg data-icon="info"');
    expect(html).toContain('<span><span class="visually-hidden">Hinweis: </span>Nur mit der Regelung.</span></span>');
  });

  it("setzt den Haken nur am gewählten Eintrag und nur, wenn die Liste ihn will", () => {
    const groups = [
      {
        key: "g",
        items: [
          { key: "a", label: "A", selected: true },
          { key: "b", label: "B" },
        ],
      },
    ];
    expect(render(groups).match(/option-list-check/g)).toBeNull();
    expect(render(groups, { checkmark: true }).match(/option-list-check"/g)).toHaveLength(1);
  });

  it("zeichnet einen Eintrag selbst, wenn die Render-Funktion etwas liefert, sonst die Vorgabe", () => {
    const html = render(
      [
        {
          key: "g",
          items: [
            { key: "a", label: "A" },
            { key: "b", label: "B" },
          ],
        },
      ],
      {
        renderLabel: (item, { active }) => (item.key === "b" ? createElement("strong", null, `${item.label}${active ? " aktiv" : ""}`) : undefined),
      },
    );
    expect(html).toContain("<span>A</span>");
    expect(html).toContain("<strong>B aktiv</strong>");
  });

  it("stellt die Aktionen als Gruppe „Aktionen“ neben die Liste, nicht als Option, und zählt ihre Zeilen nach den Optionen", () => {
    const html = render([{ key: "g", items: [{ key: "a", label: "A" }] }], {
      actions: [{ key: "new", label: "Neuen Kunden anlegen", icon: "plus", run: () => {} }],
    });
    expect(html).toMatch(
      /<\/div><\/div><div id="l-actions" role="group" aria-label="Aktionen" class="option-list-footer"><button id="l-1" type="button" tabindex="-1" class="combobox-option option-list-action active"><svg data-icon="plus"/,
    );
    expect(html).toContain("<span>Neuen Kunden anlegen</span></button></div>");
    expect(html.match(/role="option"/g)).toHaveLength(1);
  });

  it("zeigt den Fokusring am aktiven Eintrag nur, wenn die Tastatur ihn angesteuert hat", () => {
    const groups = [{ key: "g", items: [{ key: "a", label: "A" }] }];
    expect(render(groups)).not.toContain("option-list-keyboard");
    expect(render(groups, { keyboard: true })).toMatch(/class="combobox-popup[^"]*\boption-list-keyboard\b/);
  });

  it("zeigt statt einer leeren Liste den Hinweis", () => {
    const html = render([{ key: "g", items: [] }], { empty: createElement("p", null, "Keine Treffer") });
    expect(html).not.toContain('role="listbox"');
    expect(html).toContain("<p>Keine Treffer</p>");
  });

  it("zeichnet mit chunk nur das erste Stück und nennt die Stelle jeder Option in ihrer Gruppe", () => {
    const items = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ({ key: `${prefix}${i}`, label: `${prefix} ${i}` }));
    const groups = [
      { key: "recent", title: "Zuletzt verwendet", items: items(2, "z") },
      { key: "all", title: "Alle Kunden, A bis Z", items: items(10, "a") },
      { key: "rest", title: "Weitere", items: items(3, "r") },
    ];
    const html = render(groups, { chunk: 4, active: 0 });
    expect(html.match(/role="option"/g)).toHaveLength(4);
    expect(html).toContain('id="l-0" role="option" tabindex="-1" aria-selected="true" aria-posinset="1" aria-setsize="2"');
    expect(html).toContain('id="l-3" role="option" tabindex="-1" aria-selected="false" aria-posinset="2" aria-setsize="10"');
    expect(html).not.toContain("Weitere");
  });

  it("zeichnet mit chunk bis zur aktiven Option, auch weit unten; die Aktionen behalten ihre Zeile nach allen Optionen", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Kunde ${i}` }));
    const html = render([{ key: "g", items }], {
      chunk: 5,
      active: 17,
      actions: [{ key: "new", label: "Neuen Kunden anlegen", icon: "plus", run: () => {} }],
    });
    expect(html.match(/role="option"/g)).toHaveLength(18);
    expect(html).toContain('id="l-17" role="option"');
    expect(html).toContain('id="l-30" type="button"');
  });

  it("zeichnet ohne chunk alles und ohne Stellenangabe", () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}`, label: `Kunde ${i}` }));
    const html = render([{ key: "g", items }]);
    expect(html.match(/role="option"/g)).toHaveLength(60);
    expect(html).not.toContain("aria-setsize");
  });
});
describe("OptionList im Blatt am Handy", () => {
  const groups: OptionGroup[] = [
    {
      key: "g",
      items: [
        { key: "a", label: "Regulär", selected: true },
        { key: "b", label: "EU" },
      ],
    },
  ];

  it("misst im Blatt keine Lage am Feld und nimmt mit `control` selbst den Fokus", () => {
    const html = renderToStaticMarkup(
      createElement(
        InSheet.Provider,
        { value: true },
        createElement(OptionList, {
          id: "l",
          label: "Umsatzsteuer Einträge",
          groups,
          active: 1,
          onSelect: () => {},
          control: { ref: null, onKeyDown: () => {} },
          onOutOfView: () => {},
        }),
      ),
    );
    expect(html).toContain('class="combobox-popup in-sheet"');
    // Im Blatt kein Popover der obersten Ebene: Die Liste steht im Dialog
    expect(html).not.toContain("popover");
    expect(html).toContain('<div id="l" role="listbox" aria-label="Umsatzsteuer Einträge" tabindex="0" aria-activedescendant="l-1">');
  });

  it("bleibt ohne `control` eine Liste ohne eigenen Fokus, wie am Desktop", () => {
    const html = render(groups);
    expect(html).toContain('<div id="l" role="listbox" aria-label="Umsatzsteuer Einträge">');
    expect(html).not.toContain("in-sheet");
    expect(html).toContain('popover="manual"');
  });

  it("nennt das Blatt nach seinem Titel, dem Feldnamen, mit Griff und Kopf vor der Liste", () => {
    const ref = { current: null };
    const html = renderToStaticMarkup(
      createElement(
        OptionSheet,
        {
          id: "b",
          title: "Kunde",
          withSearch: true,
          header: createElement("input", { "aria-label": "Kunde suchen" }),
          initialFocus: ref,
          returnFocus: ref,
          onClose: () => {},
        },
        createElement(OptionList, { id: "l", label: "Treffer", groups, active: -1, onSelect: () => {}, onOutOfView: () => {} }),
      ),
    );
    expect(html).toContain('<dialog id="b" class="option-sheet with-search" aria-label="Kunde wählen">');
    expect(html).toMatch(
      /<div class="option-sheet-head"><div class="sheet-grip" aria-hidden="true"[^>]*><\/div><h2[^>]*>Kunde<\/h2><input aria-label="Kunde suchen"\/><\/div><div class="combobox-popup in-sheet"/,
    );
  });
});

describe("OptionSheet mit eigenem Inhalt", () => {
  it("trägt eigenen Inhalt und eine Fußzeile, etwa „Fertig“ für eine Wahl, die offen bleibt", () => {
    const ref = { current: null };
    const html = renderToStaticMarkup(
      createElement(
        OptionSheet,
        {
          id: "b",
          title: "Darstellung",
          initialFocus: ref,
          returnFocus: ref,
          onClose: () => {},
          footer: createElement("button", { type: "button", className: "btn" }, "Fertig"),
        },
        createElement("div", { className: "option-sheet-content" }, "Modus und Farbe"),
      ),
    );
    expect(html).toContain(
      '<div class="option-sheet-content">Modus und Farbe</div><div class="option-sheet-footer"><button type="button" class="btn">Fertig</button></div></dialog>',
    );
  });
});

describe("OptionSheet: Ton und Schließen", () => {
  const ref = { current: null };

  it("übernimmt per Klasse den Ton der Navigation; ohne `footer` steht „Schließen“ für Screenreader am Ende", () => {
    const html = renderToStaticMarkup(
      createElement(OptionSheet, { id: "b", title: "Darstellung", className: "nav-tone", initialFocus: ref, returnFocus: ref, onClose: () => {} }),
    );
    expect(html).toContain('<dialog id="b" class="option-sheet nav-tone"');
    expect(html).toMatch(/<button type="button" class="btn option-sheet-close">Schließen<\/button><\/dialog>$/);
  });

  it("braucht mit „Fertig“ in `footer` keinen versteckten Knopf „Schließen“", () => {
    const done = createElement("button", { type: "button", className: "btn" }, "Fertig");
    const html = renderToStaticMarkup(
      createElement(OptionSheet, { id: "b", title: "Darstellung", footer: done, initialFocus: ref, returnFocus: ref, onClose: () => {} }),
    );
    expect(html).not.toContain("option-sheet-close");
  });
});
