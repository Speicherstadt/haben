import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ablegenGrundText, AbschlagLautSchreiben } from "./-beleg-vorlagegrundlage.tsx";

describe("Belegseite einer Vorlagegrundlage (#3298)", () => {
  it("macht aus dem gespeicherten Grund den lesbaren Text", () => {
    expect(ablegenGrundText("kein_buchungsbeleg")).toBe("kein Buchungsbeleg");
    expect(ablegenGrundText("kein_buchungsbeleg: Abschlagsplan")).toBe("Abschlagsplan");
    expect(ablegenGrundText(null)).toBe("kein Buchungsbeleg");
  });

  it("zeigt statt der Positionsliste den Abschlag laut Schreiben", () => {
    const markup = renderToStaticMarkup(
      createElement(AbschlagLautSchreiben, {
        doc: { gross: 145200 } as Parameters<typeof AbschlagLautSchreiben>[0]["doc"],
      }),
    );
    expect(markup).toContain("Abschlag laut Schreiben");
    expect(markup).toMatch(/1\.452,00\s€/);
    expect(markup).toContain("Keine Buchungspositionen");
  });
});
