import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Darlehenszahlung } from "../../server/modules/bank/index.ts";
import { Zahlungen } from "./-darlehen-zahlungen.tsx";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search }: { children: unknown; to: string; search?: object }) =>
    createElement("a", { href: `${to}${search ? `?${new URLSearchParams(search as Record<string, string>)}` : ""}` }, children as string),
}));

const zahlung = (over: Partial<Darlehenszahlung>): Darlehenszahlung => ({ umsatz: "u1", datum: "2026-03-31", betrag: 0, teile: [], ...over });
const text = (zahlungen: Darlehenszahlung[]) =>
  renderToStaticMarkup(createElement(Zahlungen, { zahlungen }))
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|")
    .replace(/\u00a0/g, " ");

describe("Karte „Zahlungen“ am Darlehen (#325)", () => {
  it("nennt eine aufgeteilte Rate mit ihren Teilen, eine einzelne Zahlung nach ihrem Teil und führt auf den Umsatz", () => {
    const rate = zahlung({
      betrag: -840_00,
      teile: [
        { teil: "tilgung", betrag: -800_00 },
        { teil: "zins", betrag: -40_00 },
      ],
    });
    expect(text([rate])).toContain("|Rate vom 31.03.2026|Tilgung 800,00 € · Zinsen 40,00 €|-840,00 €|");
    expect(text([zahlung({ betrag: -40_00, teile: [{ teil: "zins", betrag: -40_00 }] })])).toContain("|Zinsen vom 31.03.2026|-40,00 €|");
    expect(renderToStaticMarkup(createElement(Zahlungen, { zahlungen: [rate] }))).toContain('href="/bank?umsatz=u1&amp;konto=alle&amp;filter=alle"');
  });

  it("nennt eine Auszahlung mit einbehaltener Gebühr nicht „Rate“ und zeigt, was abging", () => {
    const auszahlung = zahlung({
      betrag: 9_900_00,
      teile: [
        { teil: "auszahlung", betrag: 10_000_00 },
        { teil: "gebuehr", betrag: -100_00 },
      ],
    });
    expect(text([auszahlung])).toContain("|Auszahlung vom 31.03.2026|Auszahlung 10.000,00 € · Gebühren -100,00 €|9.900,00 €|");
    const mitErstattung = zahlung({
      betrag: -760_00,
      teile: [
        { teil: "tilgung", betrag: -800_00 },
        { teil: "zins", betrag: 40_00 },
      ],
    });
    expect(text([mitErstattung])).toContain("|Rate vom 31.03.2026|Tilgung -800,00 € · Zinsen 40,00 €|-760,00 €|");
  });

  it("sagt ohne Zahlung, wo man sie zuordnet", () => {
    expect(text([])).toContain("Noch keine Zahlung. Auszahlung und Raten ordnest du im |Bankabgleich| zu.");
  });
});
