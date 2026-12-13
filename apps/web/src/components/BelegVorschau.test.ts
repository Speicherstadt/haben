import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BelegVorschau } from "./BelegVorschau.tsx";

// Die Seiten lädt erst der Browser
vi.mock("../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn(), sucheImBeleg: vi.fn() }));

const html = (mimeType: string, filename = "beleg.pdf") => renderToStaticMarkup(createElement(BelegVorschau, { beleg: { id: "b1", mimeType, filename } }));

describe("Vorschau eines Belegs, auf der Belegseite und auf der Bankseite (#2187)", () => {
  it("PDF und Bild in der Seitenansicht von Haben, ohne Rahmen des Browsers; der Viewer baut sich erst im Browser (#2155)", () => {
    // Leiste, Seiten, „Öffnen“ und Fundstellen prüft e2e/seitenansicht.spec.ts: Der Viewer aus @speicherstadt/pdf ist DOM ohne React
    for (const [mimeType, name] of [
      ["application/pdf", "beleg.pdf"],
      ["image/jpeg", "quittung.jpg"],
    ]) {
      const vorschau = html(mimeType!, name);
      expect(vorschau).toBe('<div class="seitenansicht" data-breite="schmal"></div>');
    }
  });

  it("XML und HEIC: keine Vorschau, aber die Datei zum Öffnen", () => {
    expect(html("application/xml", "rechnung.xml")).toContain("Für XML-Rechnungen gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain("Für dieses Format gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain('href="/api/beleg/b1"');
  });
});
