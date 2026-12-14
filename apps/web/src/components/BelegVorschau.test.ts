import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BelegVorschau } from "./BelegVorschau.tsx";

// Die Seiten lädt erst der Browser
vi.mock("../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));

const html = (mimeType: string, filename = "beleg.pdf") => renderToStaticMarkup(createElement(BelegVorschau, { beleg: { id: "b1", mimeType, filename } }));

describe("Vorschau eines Belegs, auf der Belegseite und auf der Bankseite (#2187)", () => {
  it("PDF in der Belegansicht mit dem Viewer aus @speicherstadt/pdf, ohne Rahmen des Browsers; „Öffnen“ führt zum Original (#2155)", () => {
    const pdf = html("application/pdf");
    expect(pdf).toContain('<div class="beleg-ansicht">');
    expect(pdf).not.toContain("<iframe");
    expect(pdf).toMatch(/<a class="btn btn-sm btn-ghost" href="\/api\/beleg\/b1" target="_blank" rel="noreferrer">.*Öffnen<\/a>/);
    // Den Viewer baut erst der Browser; bis dahin lädt nichts die Datei
    expect(pdf).toContain('<div class="beleg-ansicht-flaeche"></div>');
    expect(pdf).not.toContain("<img");
  });

  it("Bild in derselben Ansicht", () => {
    const bild = html("image/jpeg", "quittung.jpg");
    expect(bild).toContain('<div class="beleg-ansicht">');
    expect(bild).toContain('href="/api/beleg/b1"');
  });

  it("XML und HEIC: keine Vorschau, aber die Datei zum Öffnen", () => {
    expect(html("application/xml", "rechnung.xml")).toContain("Für XML-Rechnungen gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain("Für dieses Format gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain('href="/api/beleg/b1"');
  });
});
