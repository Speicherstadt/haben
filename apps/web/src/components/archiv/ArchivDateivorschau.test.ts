import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArchivDateivorschau } from "./ArchivDateivorschau.tsx";

vi.mock("../../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));

const html = (mimeType: string, filename: string) =>
  renderToStaticMarkup(createElement(ArchivDateivorschau, { datei: { id: "a1", filename, mimeType }, src: "/api/altbeleg/a1", archiv: "altbeleg" }));

describe("Dateivorschau im Archiv (#2597)", () => {
  it.each([
    ["image/jpeg", "beleg.jpg"],
    ["image/png", "beleg.png"],
  ])("zeigt %s als Bild mit Zoom und Drehen", (mimeType, filename) => {
    const bild = html(mimeType, filename);
    expect(bild).toContain('<div class="seitenansicht">');
    expect(bild).toContain(`<img src="/api/altbeleg/a1" alt="Datei ${filename}"`);
    for (const knopf of ["Herauszoomen", "Heranzoomen", "Drehen"]) expect(bild).toContain(`aria-label="${knopf}"`);
  });

  it("verwendet für PDFs die Seitenansicht und für XML den Sandbox-Rahmen", () => {
    expect(html("application/pdf", "beleg.pdf")).toContain('class="seite seite-leer"');
    expect(html("application/pdf", "beleg.pdf")).not.toContain("<iframe");
    expect(html("application/xml", "beleg.xml")).toContain('<iframe class="doc-preview" src="/api/altbeleg/a1" title="Datei beleg.xml" sandbox=""');
  });
});
