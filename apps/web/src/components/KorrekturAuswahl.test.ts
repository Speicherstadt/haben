import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PreisBasis } from "../lib/preis-worte.ts";

vi.mock("./FormDialog.tsx", () => ({ FormDialog: ({ children }: { children: unknown }) => children }));
const { KorrekturAuswahl } = await import("./KorrekturAuswahl.tsx");

const position = { id: "p1", nummer: "1", description: "Kurs", quantity: 2000, unit: "Std." as const, unitPrice: 5_000 };
const auswahl = (preise: PreisBasis) =>
  renderToStaticMarkup(
    createElement(KorrekturAuswahl, {
      positionen: [{ ...position, taxRate: 0, discountAmount: null, discountPercent: null }],
      ...{ waehrung: "EUR", preise, schliessen: () => {}, uebernehmen: () => {} },
    }),
  ).replace(/[\u00a0\u202f]/g, " ");

it("nennt Preisart und Steuersatz nur mit Umsatzsteuer, auch den Nullsteuersatz (#4498)", () => {
  expect(auswahl("netto")).toContain("Betrag netto vor Gesamtrabatt");
  expect(auswahl("netto")).toContain("2 Std. · 0 %");
  const ohne = auswahl(null);
  expect(ohne).toContain("Betrag vor Gesamtrabatt");
  expect(ohne).toContain("2 Std.<");
  expect(ohne).not.toContain("%");
});
