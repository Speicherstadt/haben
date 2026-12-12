import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArbeitszimmerAufstellungLink, arbeitszimmerAufstellungMoeglich } from "./-jahr-teile.tsx";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
// Die Karten der Seite holen Server-Funktionen; hier zählt nur der eine Link
vi.mock("./-jahr-senden.tsx", () => ({ FORM_LABEL: {}, SubmitPanel: () => null }));
vi.mock("../../../server/functions/annual.ts", () => ({ saveAnnualFigures: vi.fn() }));

/*
 * Der Abruf der Jahresaufstellung (#2934) an der Anlage EÜR: Er hängt an der Datenlage und nicht an der Rechtsform — Belege
 * mit Fläche gibt es auch in der GbR. Ohne Aufwendungen und ohne Pauschale erscheint er nicht.
 */

const html = (props: { year?: number; figures?: { arbeitszimmer?: number }; jahrespauschale?: number } = {}) =>
  renderToStaticMarkup(
    createElement(ArbeitszimmerAufstellungLink, {
      year: 2025,
      figures: {},
      jahrespauschale: 0,
      ...props,
    }),
  );

describe("Jahresaufstellung an der Anlage EÜR", () => {
  it("verlinkt das PDF, sobald das Jahr Aufwendungen auf dem Arbeitszimmer hat", () => {
    const markup = html({ figures: { arbeitszimmer: 253_506 } });
    expect(markup).toContain('href="/api/jahreserklaerung/arbeitszimmer/2025"');
    expect(markup).toContain("Jahresaufstellung des Arbeitszimmers (PDF)");
    // Der Link sagt, was das Blatt nicht tut: die beiden Wege addieren
    expect(markup).toContain("addiert die beiden Wege nicht");
  });

  it("verlinkt auch ein Jahr, in dem nur die Pauschale gebucht ist", () => {
    expect(html({ figures: { arbeitszimmer: 126_000 }, jahrespauschale: 126_000 })).toContain("/api/jahreserklaerung/arbeitszimmer/2025");
    expect(arbeitszimmerAufstellungMoeglich({ arbeitszimmer: 126_000 }, 126_000)).toBe(true);
  });

  it("zeigt ohne Aufwendungen und ohne Pauschale nichts", () => {
    expect(html()).toBe("");
    expect(html({ figures: {}, jahrespauschale: 0 })).toBe("");
    expect(arbeitszimmerAufstellungMoeglich({ arbeitszimmer: 0 }, 0)).toBe(false);
  });

  it("trägt kein Tor über die Rechtsform, nur über die Datenlage", () => {
    const quelle = readFileSync(new URL("./-jahr-teile.tsx", import.meta.url), "utf8");
    const block = quelle.slice(quelle.indexOf("export function arbeitszimmerAufstellungMoeglich"), quelle.indexOf("export function EuerSection"));
    expect(block).not.toMatch(/rechtsform|isEinzelunternehmen|gbr/i);
    // Und der Link steht in der Karte der Anlage EÜR, unter der EÜR-Liste
    const euer = quelle.slice(quelle.indexOf("export function EuerSection"));
    expect(euer).toContain("<EuerTabelle data={data} />");
    expect(euer.indexOf("<ArbeitszimmerAufstellungLink")).toBeGreaterThan(euer.indexOf("<EuerTabelle data={data} />"));
    expect(euer.indexOf("<ArbeitszimmerAufstellungLink")).toBeLessThan(euer.indexOf('<SubmitPanel form="euer"'));
  });
});
