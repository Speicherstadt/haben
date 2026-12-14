import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewTabLink } from "./NewTabLink.tsx";

describe("NewTabLink: Link in einen neuen Tab (DESIGN.md, Navigation)", () => {
  it("öffnet in neuem Tab ohne Zugriff auf Haben und nennt das dem Screenreader", () => {
    const html = renderToStaticMarkup(createElement(NewTabLink, { href: "https://haben.app/", className: "btn" }, "Anleitung"));
    expect(html).toBe(
      '<a href="https://haben.app/" class="btn" target="_blank" rel="noopener noreferrer">Anleitung<span class="visually-hidden"> (öffnet in neuem Tab)</span></a>',
    );
  });

  it("hängt den Zusatz an einen eigenen Namen, der den Inhalt verdeckt", () => {
    const html = renderToStaticMarkup(createElement(NewTabLink, { href: "/api/x", "aria-label": "PDF der Abfrage vom 01.12.2026" }, "PDF"));
    expect(html).toContain('aria-label="PDF der Abfrage vom 01.12.2026 (öffnet in neuem Tab)"');
  });
});
