import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const adresse = { suche: "Nordwerk", von: "2026-01-01", bis: "2026-12-31", status: "storniert", seite: 2 };

type LinkProps = { children: ReactNode; to: string; search: (prev: object) => object; "aria-current"?: "page" };

// Der Ersatz schreibt die Suchparameter, zu denen der Link führt, in ein Attribut
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, "aria-current": current }: LinkProps) =>
    createElement("a", { href: to, "data-search": JSON.stringify(search(adresse)), "aria-current": current }, children),
}));

import { Seitenwahl, StandChips } from "./VerkaufslistenFilter.tsx";

const ziele = (html: string) =>
  [...html.matchAll(/data-search="([^"]*)"[^>]*>([^<]*)</g)].map(([, search, text]) => [text, JSON.parse(search!.replaceAll("&quot;", '"'))]);

it("behält beim Wechsel des Chips Suche und Zeitraum und beginnt auf Seite 1", () => {
  const namen = { entwurf: "Entwürfe", storniert: "Storniert" };
  const html = renderToStaticMarkup(createElement(StandChips<keyof typeof namen>, { liste: "/lieferscheine", namen, gewaehlt: "storniert" }));
  const ohneStand = { suche: "Nordwerk", von: "2026-01-01", bis: "2026-12-31" };
  expect(ziele(html)).toEqual([
    ["Alle", ohneStand],
    ["Entwürfe", { ...ohneStand, status: "entwurf" }],
    ["Storniert", { ...ohneStand, status: "storniert" }],
  ]);
  expect(html.match(/aria-current="page"[^>]*>[^<]*/g)).toEqual(['aria-current="page">Storniert']);
});

it("behält beim Blättern alle Filter und bietet nur vorhandene Seiten an", () => {
  const seiten = (total: number, offset: number) =>
    ziele(renderToStaticMarkup(createElement(Seitenwahl, { liste: "/lieferscheine", label: "Seiten", stand: { total, limit: 50, offset } })));
  expect(seiten(50, 0)).toEqual([]);
  expect(seiten(51, 0)).toEqual([["Nächste Seite", { ...adresse, seite: 2 }]]);
  expect(seiten(100, 50)).toEqual([["Vorherige Seite", { ...adresse, seite: 1 }]]);
  expect(seiten(101, 50)).toEqual([
    ["Vorherige Seite", { ...adresse, seite: 1 }],
    ["Nächste Seite", { ...adresse, seite: 3 }],
  ]);
});
