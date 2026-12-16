import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ablegenGrundText, AbschlagLautSchreiben } from "./-beleg-vorlagegrundlage.tsx";

describe("Belegseite einer Vorlagegrundlage (#3298)", () => {
  it("macht aus dem gespeicherten Grund den lesbaren Text", () => {
    expect(ablegenGrundText("kein_buchungsbeleg")).toBe("");
    expect(ablegenGrundText("kein_buchungsbeleg: Abschlagsplan")).toBe("Abschlagsplan");
    expect(ablegenGrundText(null)).toBe("");
  });

  it("zeigt statt der Positionsliste Betrag, Laufzeit und die Belegzeilen aus der Auslesung", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 145200, serviceFrom: "2026-01-01", serviceTo: "2026-12-31" } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: [{ beschreibung: "12 × 121,00 €", satz: 1900, netto: 12100 }],
      }),
    );
    expect(markup).toContain("Abschlag laut Schreiben");
    expect(markup).toMatch(/1\.452,00\s€/);
    expect(markup).toContain("Laufzeit: 01.01.2026–31.12.2026");
    expect(markup).toContain("12 × 121,00 €");
    expect(markup).toMatch(/121,00\s€/);
    expect(markup).toContain("Keine Buchungspositionen");
  });
});
