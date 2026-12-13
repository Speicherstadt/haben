import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FaelligeJetztAnlegen } from "./-faellige-knopf.tsx";
import type { FaelligeBelege } from "./-faellige.ts";

const nichts = () => {};

const dreizehn: FaelligeBelege = { anzahl: 13, erster: "2025-12-01", letzter: "2026-12-01", vorlagen: 1 };

const markup = (faellig: FaelligeBelege) => renderToStaticMarkup(createElement(FaelligeJetztAnlegen, { faellig, busy: false, onRun: nichts }));

describe("Knopf „fällige jetzt anlegen“", () => {
  it("nennt die Zahl der Belege, nicht die der Vorlagen: ein Dauerbeleg seit 13 Monaten sind 13 Belege", () => {
    const html = markup(dreizehn);
    expect(html).toContain("13 fällige Belege jetzt anlegen");
    expect(html).not.toContain("1 fällige");
  });

  it("ein einzelner Beleg steht in der Einzahl", () => {
    expect(markup({ anzahl: 1, erster: "2026-12-01", letzter: "2026-12-01", vorlagen: 1 })).toContain("1 fälligen Beleg jetzt anlegen");
  });

  it("legt beim Anzeigen nichts an und bestätigt nichts: die Rückfrage kommt erst mit dem Klick", () => {
    const html = markup(dreizehn);
    expect(html).not.toContain("01.12.2025");
    expect(html).not.toContain("<dialog");
  });
});
