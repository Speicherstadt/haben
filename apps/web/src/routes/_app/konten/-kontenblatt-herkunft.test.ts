import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search }: { children: ReactNode; to: string; params?: Record<string, string>; search?: Record<string, unknown> }) => {
    const pfad = Object.entries(params ?? {}).reduce((p, [name, wert]) => p.replace(`$${name}`, wert), to);
    const suche = new URLSearchParams(Object.entries(search ?? {}).map(([k, v]) => [k, String(v)])).toString();
    return createElement("a", { href: suche ? `${pfad}?${suche}` : pfad }, children);
  },
}));
import { SourceLink } from "./-kontenblatt-herkunft.tsx";

const zeile = (sourceType: string) =>
  ({
    entryId: "e1",
    date: "2025-12-31",
    description: "Arbeitszimmer 2025: Jahrespauschale, 12 Monate",
    sourceType,
    sourceId: "p1",
    invoiceId: null,
    documentId: null,
    transactionId: null,
    voucherId: null,
    reversal: false,
  }) as never;

describe("Kontenblatt: Herkunft einer Pauschale", () => {
  // Die Jahrespauschale hat seit #2391 eine eigene Herkunft. Auf dem Kontenblatt von 4288/6348 stand sie ohne Link,
  // während jede andere Pauschale auf die Seite Pauschalen führt, und zwar in das Jahr der Buchung.
  it.each(["pauschale", "pauschaleArbeitszimmer"])("%s verweist auf /pauschalen des Jahres", (sourceType) => {
    const html = renderToStaticMarkup(createElement(SourceLink, { zeile: zeile(sourceType), rolle: "inhaber" }));
    expect(html).toBe(`<a href="/pauschalen?jahr=2025">${sourceType === "pauschale" ? "Pauschale" : "Arbeitszimmer"}</a>`);
  });
});
