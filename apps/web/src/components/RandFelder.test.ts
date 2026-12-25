import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_DESIGN, type LayoutDocumentType, type LetterheadDesign } from "@haben/core";
import { describe, expect, it } from "vitest";
import type { LayoutHints } from "./LayoutHint.tsx";
import { RandFelder } from "./RandFelder.tsx";

const zeigen = (design: Partial<LetterheadDesign>, props: { disabled?: boolean; art?: LayoutDocumentType; hints?: LayoutHints } = {}) =>
  renderToStaticMarkup(createElement(RandFelder, { design: { ...DEFAULT_DESIGN, ...design }, onChange: () => {}, error: () => undefined, ...props }));

const elegant = { kind: "eingebaut", id: "elegant" } as const;
const eigenes = { kind: "eigen", id: "8d0f6a4e-2c11-4c3e-9a55-3f1c2b7d9e01" } as const;

describe("Ränder neben dem Briefpapier (#665)", () => {
  it("nennt die Vorgaben, die mit leerem Feld gelten", () => {
    const html = zeigen({ backgroundMarginRight: 55 });
    expect(html).toContain("Leer gelten 25 mm");
    expect(html).toContain("Leer gelten 20 mm");
    expect(html).toContain('value="55"');
  });

  it("sagt, auf welche Belege sie wegen der Randspalte nicht wirken und was hilft", () => {
    const layouts = { ...DEFAULT_DESIGN.layouts, rechnung: elegant, mahnung: elegant };
    expect(zeigen({ layouts })).toContain("Wirkt nicht auf Rechnungen und Mahnungen: Dort steht der Fuß in der Randspalte.");
    expect(zeigen({ layouts, layoutOptions: { elegant: { fuss: "unten" } } })).not.toContain("Wirkt nicht");
    // Neben der Vorschau zählt nur ihre Belegart, ohne Briefpapier gar keine
    expect(zeigen({ layouts }, { art: "rechnung" })).toContain("Wirkt nicht auf Rechnungen:");
    expect(zeigen({ layouts }, { art: "angebot" })).not.toContain("Wirkt nicht");
    expect(zeigen({ layouts }, { disabled: true })).not.toContain("Wirkt nicht");
  });

  it("sperrt die Felder und nennt den Grund, wenn kein eigenes Layout die Ränder verwendet", () => {
    const hints = { backgroundMargins: { aus: true, text: "Das Layout „Alt“ verwendet weder look.marginLeft noch look.marginRight." } } as LayoutHints;
    const html = zeigen({ layouts: { ...DEFAULT_DESIGN.layouts, rechnung: eigenes } }, { hints });
    expect(html.match(/<input[^>]*disabled/g)).toHaveLength(2);
    expect(html.match(/aria-describedby="[^"]*layout-hint-backgroundMargins/g)).toHaveLength(2);
    expect(html).toContain("Das Layout „Alt“ verwendet weder");
  });
});
