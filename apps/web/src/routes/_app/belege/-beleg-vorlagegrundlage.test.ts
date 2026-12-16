import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ablegenGrundText, AbschlagLautSchreiben, abschlagKlammer } from "./-beleg-vorlagegrundlage.tsx";

const zwolfAbschlaege = Array.from({ length: 12 }, (_, i) => ({ beschreibung: `Abschlag ${i + 1}`, satz: 1900, netto: 10168 }));

describe("Belegseite einer Vorlagegrundlage (#3298)", () => {
  it("macht aus dem gespeicherten Grund den lesbaren Text", () => {
    expect(ablegenGrundText("kein_buchungsbeleg")).toBe("");
    expect(ablegenGrundText("kein_buchungsbeleg: Abschlagsplan")).toBe("Abschlagsplan");
    expect(ablegenGrundText(null)).toBe("");
  });

  it("zeigt Betrag, Laufzeit und gleiche Abschlagzeilen als Klammer", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 145200, serviceFrom: "2026-01-01", serviceTo: "2026-12-31" } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: zwolfAbschlaege,
      }),
    );
    expect(markup).toContain("Abschlag laut Schreiben");
    expect(markup).toMatch(/1\.452,00\s€/);
    expect(markup).toMatch(/\(12 × 121,00\s€\)/);
    expect(markup).toContain("Laufzeit: 01.01.2026–31.12.2026");
    expect(markup).toContain("Keine Buchungspositionen");
  });

  it("zeigt beim Mietvertrag ohne Betrag kein „Abschlag laut Schreiben“", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 0, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: [],
      }),
    );
    expect(markup).not.toContain("Abschlag laut Schreiben");
    expect(markup).not.toMatch(/0,00\s€/);
    expect(markup).toContain("Vorlagegrundlage");
    expect(markup).toContain("Keine Buchungspositionen");
  });

  it("setzt keine Klammer bei einem einzelnen Abschlag (E.ON-Vertragsbestätigung)", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 7700, serviceFrom: null, serviceTo: null } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
        zeilen: [{ beschreibung: "Abschlag Strom pro Monat", satz: 1900, netto: 6471 }],
      }),
    );
    expect(markup).toMatch(/77,00\s€/);
    expect(markup).not.toContain("×");
  });

  it("setzt keine Klammer, wenn die Zeilen verschieden sind oder nicht zum Betrag passen", () => {
    expect(abschlagKlammer({ gross: 145200 }, zwolfAbschlaege)).toMatch(/^\(12 × 121,00\s€\)$/);
    expect(abschlagKlammer({ gross: 145200 }, [...zwolfAbschlaege, { satz: 1900, netto: 5000 }])).toBeNull();
    expect(abschlagKlammer({ gross: 145201 }, zwolfAbschlaege)).toBeNull();
    expect(abschlagKlammer({ gross: 7700 }, [{ satz: 1900, netto: 6471 }])).toBeNull();
    expect(abschlagKlammer({ gross: 0 }, [])).toBeNull();
  });
});
