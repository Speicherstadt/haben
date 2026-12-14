import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BetrieblichZeilen } from "./-beleg-abrechnung.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Der betriebliche Gesamtanteil als Summe (#3005, Nebenbefund 3): Angezeigt wurde nur die Prozentzeile je Position; bei
 * vielen Positionen musste der Nutzer die Entnahme selbst zusammenzählen. Die Summenzeile nennt betrieblich und privat
 * über alle Positionen, die Entnahme in der Zahl, die gebucht wird. Alle Beträge sind erfunden.
 */

function zeilen(entnahmen: Map<number, { net: number; tax: number }> | null, gross: number | null) {
  const f = { gross, entnahmen } as unknown as DocumentFormState;
  return renderToStaticMarkup(createElement(BetrieblichZeilen, { f }));
}

describe("Summenzeile betrieblicher Gesamtanteil", () => {
  it("nennt betrieblich und privat als Summen über alle Positionen", () => {
    // Kostensumme 119,00 €, davon 40,00 € netto und 7,60 € Steuer privat: betrieblich bleiben 71,40 €
    const html = zeilen(new Map([[1900, { net: 4_000, tax: 760 }]]), 11_900);
    expect(html).toContain("davon betrieblich");
    expect(html).toMatch(/71,40\s€/);
    expect(html).toContain("davon privat (Entnahme)");
    expect(html).toMatch(/47,60\s€/);
  });

  it("zeigt ohne Privatanteil nichts", () => {
    expect(zeilen(new Map(), 11_900)).toBe("");
    expect(zeilen(null, 11_900)).toBe("");
  });
});
