import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LeistenEnde } from "./Belegansicht.tsx";
import { BelegVorschau } from "./BelegVorschau.tsx";

// Die Seiten lädt erst der Browser
vi.mock("../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));
// Die Gruppe am Ende der Leiste hängt erst im Browser der Viewer ein (`toolbarEnd`); hier steht sie mit derselben Adresse
// hinter der Ansicht
vi.mock("./Belegansicht.tsx", async (original) => {
  const echt = await original<typeof import("./Belegansicht.tsx")>();
  const { createElement: element, Fragment } = await import("react");
  return {
    ...echt,
    Belegansicht: (props: Parameters<typeof echt.Belegansicht>[0]) =>
      element(Fragment, null, element(echt.Belegansicht, props), element(echt.LeistenEnde, { oeffnen: props.oeffnen, eng: false })),
  };
});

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

  it("Eng nur das Symbol von „Öffnen“, mit seinem Namen", () => {
    const eng = renderToStaticMarkup(createElement(LeistenEnde, { oeffnen: "/api/beleg/b1", eng: true }));
    expect(eng).toMatch(
      /<a class="btn btn-sm btn-ghost btn-icon" href="\/api\/beleg\/b1" target="_blank" rel="noreferrer" aria-label="Öffnen" title="Öffnen">/,
    );
    expect(eng).not.toContain("Öffnen</a>");
  });

  it("XML und HEIC: keine Vorschau, aber die Datei zum Öffnen", () => {
    expect(html("application/xml", "rechnung.xml")).toContain("Für XML-Rechnungen gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain("Für dieses Format gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain('href="/api/beleg/b1"');
  });
});
