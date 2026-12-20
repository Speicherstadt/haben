import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MeinElsterWerte } from "./MeinElsterWerte.tsx";

/* Karte „In Mein ELSTER eintragen“ (#2110): Ist der Knopf gesperrt, steht der Grund sichtbar darüber und hängt per aria-describedby am Knopf */

const html = (sperrgrund: ReactNode) =>
  renderToStaticMarkup(createElement(MeinElsterWerte, { load: async () => ({ felder: [] }), label: "Umsatzsteuererklärung 2025", sperrgrund }));
const knopf = (markup: string) => /<button[^>]*>/.exec(markup)?.[0] ?? "";

describe("MeinElsterWerte", () => {
  it("ohne Sperrgrund: kurzer Satz mit Anleitungslink, Knopf frei, kein Satz darüber", () => {
    const markup = html(null);
    expect(markup).toContain("Haben für Mein ELSTER");
    expect(markup).toContain("Anleitung");
    expect(markup).not.toContain("Ohne eigene Hersteller-ID");
    expect(knopf(markup)).not.toContain("disabled");
    expect(knopf(markup)).not.toContain("aria-describedby");
  });

  it("mit Sperrgrund: der Satz über dem Knopf, der Knopf gesperrt und von ihm beschrieben", () => {
    const markup = html("Keine Umsätze und keine Vorsteuer: eine Nullerklärung geht über das ELSTER-Portal.");
    const id = /<p id="([^"]+)"[^>]*>Keine Umsätze/.exec(markup)?.[1];
    expect(id).toBeTruthy();
    expect(knopf(markup)).toContain('disabled=""');
    expect(knopf(markup)).toContain(`aria-describedby="${id}"`);
    expect(markup.indexOf("Keine Umsätze")).toBeLessThan(markup.indexOf("Werte für Mein ELSTER kopieren"));
  });
});
