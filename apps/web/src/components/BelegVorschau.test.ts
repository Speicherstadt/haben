import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BelegVorschau } from "./BelegVorschau.tsx";

// Die Seiten lädt erst der Browser
vi.mock("../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));

const html = (mimeType: string, filename = "beleg.pdf") => renderToStaticMarkup(createElement(BelegVorschau, { beleg: { id: "b1", mimeType, filename } }));

describe("Vorschau eines Belegs, auf der Belegseite und auf der Bankseite (#2187)", () => {
  it("PDF in der Seitenansicht von Haben, ohne Rahmen des Browsers; „Öffnen“ führt zum Original (#2155)", () => {
    const pdf = html("application/pdf");
    expect(pdf).toContain('<div class="seitenansicht">');
    expect(pdf).not.toContain("<iframe");
    expect(pdf).toMatch(
      /<a class="btn btn-sm btn-ghost" href="\/api\/beleg\/b1" target="_blank" rel="noopener noreferrer">.*Öffnen<\/span><span class="visually-hidden"> \(öffnet in neuem Tab\)<\/span><\/a>/,
    );
    // Die Seiten kommen erst im Browser; bis dahin steht ein leeres Blatt da und nichts lädt die Datei
    expect(pdf).toContain('class="seite seite-leer"');
    expect(pdf).not.toContain("<img");
  });

  it("Bild im selben Blatt mit denselben Knöpfen, mit dem Dateinamen als Alternativtext", () => {
    const bild = html("image/jpeg", "quittung.jpg");
    expect(bild).toContain('<div class="seitenansicht">');
    expect(bild).toContain('<img src="/api/beleg/b1" alt="Beleg quittung.jpg"');
    for (const knopf of ["Herauszoomen", "Heranzoomen", "Drehen"]) expect(bild).toContain(`aria-label="${knopf}"`);
    // Ein Bild hat keine Seiten
    expect(bild).not.toContain("Seite 1");
  });

  it("XML und HEIC: keine Vorschau, aber die Datei zum Öffnen", () => {
    expect(html("application/xml", "rechnung.xml")).toContain("Für XML-Rechnungen gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain("Für dieses Format gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain('href="/api/beleg/b1"');
  });
});
