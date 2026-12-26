import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { EigeneSeiteNav } from "../../../lib/navigation.ts";

const state = vi.hoisted(() => ({ page: {} as unknown }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useLoaderData: () => state.page,
    useRouteContext: () => ({ user: { role: "inhaber" } }),
  }),
  Link: ({ children, to }: { children: ReactNode; to: string }) => createElement("a", { href: to }, children),
  notFound: () => new Error("notFound"),
}));
import { Route } from "./$id.tsx";

const SEITE: EigeneSeiteNav = { id: "s1", name: "Bestellungen", url: "https://haben.example.de:8443/liste", position: "after", openMode: "frame" };

function html(page: EigeneSeiteNav) {
  state.page = page;
  return renderToStaticMarkup(createElement(Route.options.component as ComponentType));
}

describe("Eigene Seite", () => {
  it("lädt eine gesperrte Seite nicht und führt zum Ändern der Adresse", () => {
    const seite = html({ ...SEITE, blocked: true });
    expect(seite).toContain("Haben öffnet diese Seite nicht");
    expect(seite).toContain("Adresse ändern");
    expect(seite).not.toContain("<iframe");
    expect(seite).not.toContain(SEITE.url);
  });

  it("lädt auch einen gesperrten Link des Betreibers nicht und zeigt keinen Knopf, weil nur er ihn ändern kann", () => {
    const seite = html({ ...SEITE, id: "betreiber-1", openMode: "new_tab", blocked: true });
    expect(seite).toContain("Den Link kann nur der Betreiber ändern.");
    expect(seite).not.toContain("Adresse ändern");
    expect(seite).not.toContain("<iframe");
    expect(seite).not.toContain(SEITE.url);
  });

  it("zeigt eine offene Seite im Rahmen und bietet den neuen Tab an", () => {
    const seite = html(SEITE);
    expect(seite).toContain(`<iframe class="custom-page-frame" src="${SEITE.url}"`);
    expect(seite).toContain("In neuem Tab öffnen");
    expect(seite).not.toContain("Haben öffnet diese Seite nicht");
  });
});
