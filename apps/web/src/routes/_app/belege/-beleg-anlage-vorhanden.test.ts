import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => createElement("a", null, children) }));

const { VorhandeneAnlage } = await import("./-beleg-anlage-vorhanden.tsx");

/* Der Hinweis zur vorhandenen Anlage (#3938). Die Steuerberatung sieht auch einen Entwurf gesperrt, gebucht ist er damit nicht. */
it.each([
  [false, "Die Positionen erhöhen die Anschaffungskosten von"],
  [true, "Die Positionen haben die Anschaffungskosten von"],
])("gesperrtes Feld, gebucht %s", (gebucht, text) => {
  const vorhandene = [{ id: "a", name: "Automat", acquisitionDate: "2025-07-10", cost: 360_000, herstellung: false, imBau: false }];
  const anlage = { key: "1", assetId: "a", name: "Automat" } as never;
  const html = renderToStaticMarkup(createElement(VorhandeneAnlage, { anlage, vorhandene, readOnly: true, gebucht, onChange: () => {} }));
  expect(html).toContain(text);
  expect(html.includes("erhöht.")).toBe(gebucht);
});

/* Anlage im Bau (#3466): Die Kosten kommen zu den Herstellungskosten, abgeschrieben wird erst ab der Fertigstellung */
it.each([
  [
    false,
    true,
    "Die Positionen kommen zu den Herstellungskosten von",
    "(im Bau seit 05.03.2026, 18.000,00\u00a0€). Abgeschrieben wird erst ab der Fertigstellung",
  ],
  [true, true, "Die Positionen haben die Herstellungskosten von", " erhöht."],
  [false, false, "Die Positionen erhöhen die Herstellungskosten von", "(fertiggestellt am 05.03.2026, 18.000,00\u00a0€). Art und Abschreibung bleiben."],
])("Anlage im Bau, gebucht %s, noch im Bau %s", (gebucht, imBau, satz, ende) => {
  const vorhandene = [{ id: "b", name: "Spezialanhänger", acquisitionDate: "2026-03-05", cost: 1_800_000, herstellung: true, imBau }];
  const anlage = { key: "1", assetId: "b", name: "Spezialanhänger" } as never;
  const html = renderToStaticMarkup(createElement(VorhandeneAnlage, { anlage, vorhandene, readOnly: true, gebucht, onChange: () => {} }));
  expect(html).toContain(satz);
  expect(html).toContain(ende);
  expect(html).not.toContain("angeschafft am");
});
