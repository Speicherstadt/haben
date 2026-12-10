import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Betragszeile } from "../lib/betragszeile.ts";
import { DauerbelegBetraege, type DauerbelegState } from "./DauerbelegTeile.tsx";

// Die Kontaktauswahl des Formulars zieht die Server Functions und damit die Umgebungsprüfung nach; hier wird nichts davon
// gebraucht, die Beträge stehen ohne Kontakte da
vi.mock("../server/functions/contacts.ts", () => ({ getContactDetail: vi.fn(), saveContact: vi.fn() }));
vi.mock("../server/functions/bankverbindungen.ts", () => ({ getBankverbindungAuswahl: vi.fn() }));

/*
 * Beträge je Termin im Dauerbeleg (#2816, #2812): Jede Position trägt ihre eigene Kategorie, ohne eigene die der Vorlage.
 * An einer Miete steht der Privatanteil nach Fläche als Unterzeile mit denselben Feldern wie am Beleg, die Entnahme folgt
 * dem Satz.
 */

const MIETE = "aaaaaaaa-1111-4111-8111-111111111111";
const ENTNAHME = "bbbbbbbb-2222-4222-8222-222222222222";

const v: DauerbelegState = {
  name: "Büromiete Hafenstraße",
  supplierName: "Hafen Immobilien",
  supplierUstId: "",
  supplierContactId: null,
  reference: "",
  category: "miete",
  payment: "bank",
  note: "",
  recurrence: "P1M",
  nextDate: "2026-09-01",
  endDate: "",
  dueDays: "3",
};

const zeile = (patch: Partial<Betragszeile>): Betragszeile => ({
  key: 1,
  taxRate: 1900,
  net: "1.000,00",
  tax: "190,00",
  gross: "1.190,00",
  taxTouched: false,
  basis: "net",
  ...patch,
});

const render = (amounts: Betragszeile[], parsed: { net: number; tax: number }[]) =>
  renderToStaticMarkup(
    createElement(DauerbelegBetraege, {
      v,
      set: () => {},
      error: () => undefined,
      categories: [
        { value: "miete", label: "Miete" },
        { value: "telefon", label: "Telefon" },
      ],
      amounts,
      parsed,
      nachweis: "ausweis" as const,
      sums: { net: 100_000, tax: 19_000, gross: 119_000 },
      updateAmount: () => {},
      removeAmount: () => {},
      addRate: () => {},
      addFlaeche: () => {},
    }),
  );

describe("Beträge je Termin: Kategorie und Fläche je Position (#2816, #2812)", () => {
  it("jede Position hat ihre Kategorie; ohne eigene zeigt sie die der Vorlage", () => {
    const html = render(
      [zeile({ category: null }), zeile({ key: 2, taxRate: 700, net: "10,00", tax: "0,70", gross: "10,70", category: "telefon" })],
      [
        { net: 100_000, tax: 19_000 },
        { net: 1_000, tax: 70 },
      ],
    );
    expect(html).toContain('aria-label="Kategorie Position 1"');
    expect(html).toContain('aria-label="Kategorie Position 2"');
    // Position 1 erbt die Kategorie der Vorlage, Position 2 trägt ihre eigene
    expect(html).toContain('value="Miete"');
    expect(html).toContain('value="Telefon"');
  });

  it("die Fläche steht als Unterzeile an der Miete, mit Rechnung und Entnahme nach dem Satz", () => {
    const html = render(
      [
        zeile({ category: "miete", zeilenKey: MIETE }),
        zeile({
          key: 2,
          net: "",
          tax: "",
          gross: "",
          category: "privatentnahme",
          zeilenKey: ENTNAHME,
          parentKey: MIETE,
          flaeche: { business: "14,77", total: "80,42" },
        }),
      ],
      [
        { net: 100_000, tax: 19_000 },
        { net: 0, tax: 0 },
      ],
    );
    expect(html).toContain("davon privat nach Fläche");
    expect(html).toContain('aria-label="Betriebliche Fläche Position 1 in Quadratmetern"');
    expect(html).toContain('aria-label="Ganze Fläche Position 1 in Quadratmetern"');
    expect(html).toContain("aufgerundet auf 18,37 %");
    // 81,63 % privat aus 1.000,00 € und 190,00 €: 816,30 € Entnahme und 155,10 € Umsatzsteuer
    expect(html).toContain("816,30\u00a0€");
    expect(html).toContain("155,10\u00a0€");
  });

  it("die Fläche bietet nur eine Position an, die es als Fläche gibt", () => {
    const miete = render([zeile({ category: "miete", zeilenKey: MIETE })], [{ net: 100_000, tax: 19_000 }]);
    expect(miete).toContain('aria-label="Weitere Aktionen Position 1"');
    const telefon = render([zeile({ category: "telefon", zeilenKey: MIETE })], [{ net: 100_000, tax: 19_000 }]);
    expect(telefon).not.toContain('aria-label="Weitere Aktionen Position 1"');
  });
});
