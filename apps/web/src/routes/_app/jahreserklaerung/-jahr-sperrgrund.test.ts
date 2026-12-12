import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type Issue, sperrgrund } from "./-jahr-teile.tsx";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
// Die Karten der Seite holen Server-Funktionen; hier zählt nur der Satz
vi.mock("./-jahr-senden.tsx", () => ({ FORM_LABEL: {}, SubmitPanel: () => null }));
vi.mock("../../../server/functions/annual.ts", () => ({ saveAnnualFigures: vi.fn() }));

/* Was die Abgabe einer Jahreserklärung sperrt, steht in der Karte „In Mein ELSTER eintragen“ über dem gesperrten Knopf (#2110) */

const text = (issues: Issue[]) => renderToStaticMarkup(createElement(Fragment, null, sperrgrund(issues)));

describe("sperrgrund", () => {
  it("ist null, solange nur Hinweise da sind, die nicht sperren", () => {
    expect(sperrgrund([])).toBeNull();
    expect(sperrgrund([{ tone: "hinweis", text: "Für keinen Monat gibt es eine in Haben gesendete Voranmeldung." }])).toBeNull();
  });

  it("nennt jeden Fehler mit seinem Link und lässt Hinweise aus", () => {
    const html = text([
      { tone: "fehler", text: "In den Firmendaten fehlt Steuernummer.", link: "/einstellungen", bereich: "firma" },
      { tone: "hinweis", text: "Für keinen Monat gibt es eine in Haben gesendete Voranmeldung." },
      { tone: "fehler", text: "Keine Umsätze und keine Vorsteuer: eine Nullerklärung geht über das ELSTER-Portal." },
    ]);
    expect(html).toBe(
      "In den Firmendaten fehlt Steuernummer. <a>Zu den Firmendaten</a> Keine Umsätze und keine Vorsteuer: eine Nullerklärung geht über das ELSTER-Portal. ",
    );
  });
});
