import { arbeitszimmerVergleich } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArbeitszimmerVergleichBlock, beleganteilAmArbeitszimmer } from "./-jahr-teile.tsx";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
// Die Karten der Seite holen Server-Funktionen; hier zählt nur der Block
vi.mock("./-jahr-senden.tsx", () => ({ FORM_LABEL: {}, SubmitPanel: () => null }));
vi.mock("../../../server/functions/annual.ts", () => ({ saveAnnualFigures: vi.fn() }));

/*
 * Die Übersicht über der EÜR-Liste (#2934): Belege gegen die Jahrespauschale, mit den beiden Toren
 * (Rechtsform, Datenlage) als eigenen Zusicherungen.
 */

const GANZJAHR = Array.from({ length: 12 }, (_, i) => i + 1);
const OHNE_MAERZ_UND_SEPTEMBER = GANZJAHR.filter((monat) => monat !== 3 && monat !== 9);

type BlockProps = Parameters<typeof ArbeitszimmerVergleichBlock>[0];
type Figures = BlockProps["figures"];

const block = (props: Partial<BlockProps> = {}): string =>
  renderToStaticMarkup(
    createElement(ArbeitszimmerVergleichBlock, {
      year: 2024,
      rechtsform: "einzelunternehmen",
      figures: {} as Figures,
      jahrespauschale: 0,
      jahrespauschaleMonate: null,
      ...props,
    }),
  );

describe("ArbeitszimmerVergleichBlock", () => {
  it("stellt im Hauptfall die Belege gegen die gesetzliche Pauschale", () => {
    // Keine Pauschale gebucht, nur Belege: 14,77 von 80,42 qm, 1.150 €/Monat
    const html = block({ figures: { arbeitszimmer: 253_506 } as Figures });
    expect(html).toContain("Arbeitszimmer: Pauschale oder tatsächliche Kosten");
    expect(html).toContain("2.535,06");
    expect(html).toContain("1.260,00");
    expect(html).toContain("Die Belege sind um 1.275,06");
  });

  it("zeigt im gebuchten Teiljahr die gekürzte Pauschale ohne Differenzzeile", () => {
    const html = block({
      figures: { arbeitszimmer: 358_506 } as Figures,
      jahrespauschale: 105_000,
      jahrespauschaleMonate: OHNE_MAERZ_UND_SEPTEMBER,
    });
    expect(html).toContain("1.050,00");
    expect(html).toContain("März");
    // Keine Differenzzeile im Teiljahr; der Satz nennt das Wort „Differenz“ selbst
    expect(html).not.toContain("Differenz (Belege minus Pauschale)");
  });

  it("lässt die Pauschale bei null Monaten mit Mittelpunkt ganz aus der Tabelle", () => {
    const html = block({
      figures: { arbeitszimmer: 379_506 } as Figures,
      jahrespauschale: 126_000,
      jahrespauschaleMonate: [],
    });
    expect(html).toContain("weder die Pauschale noch der Aufwand abziehbar");
    expect(html).not.toContain("Jahrespauschale</td>");
    expect(html).not.toContain("Differenz");
  });

  it("zeigt in der kleinen Wohnung, dass die Pauschale vorn liegt", () => {
    const html = block({ figures: { arbeitszimmer: 110_220 } as Figures });
    expect(html).toContain("Die Pauschale ist um 157,80");
  });

  it("zeigt vor 2023 kein Wahlrecht, sondern den Abzug bis 1.250 €", () => {
    const html = block({ year: 2022, figures: { arbeitszimmer: 253_506 } as Figures });
    expect(html).toContain("1.250");
    expect(html).not.toContain("nichts abziehbar");
  });

  it("nennt eine Erstattung als Erstattung", () => {
    const html = block({ figures: { arbeitszimmer: -50_000 } as Figures, jahrespauschaleMonate: GANZJAHR });
    expect(html).toContain("Erstattung");
    expect(html).toContain("500,00");
  });

  // Tor 1: Die Pauschalen-Seite gibt es nur im Einzelunternehmen; eine GbR bucht keine Pauschale, die sie nicht hat
  it("rendert in der GbR nichts", () => {
    expect(block({ rechtsform: "gbr", figures: { arbeitszimmer: 253_506 } as Figures })).toBe("");
  });

  // Tor 2: Ohne Belege und ohne gebuchte Pauschale gibt es nichts gegenüberzustellen
  it("rendert ohne Belege und ohne Pauschale nichts", () => {
    expect(block({ figures: {} as Figures })).toBe("");
    expect(block({ figures: {} as Figures, jahrespauschale: 0, jahrespauschaleMonate: null })).toBe("");
  });

  // Risiko 1 aus dem Plan: Wer figures.arbeitszimmer unverändert durchreicht, stellt die Pauschale gegen sich selbst.
  // Der Test geht deshalb über die Aufruferzeile der Seite, nicht über einen von Hand gesetzten Beleganteil: Ohne den
  // Abzug wäre beleganteil 126.000 und die Differenz 0 — der Fehler muss rot werden, nicht grün.
  it("zieht die gebuchte Pauschale vom Arbeitszimmer ab, bevor sie gegen die Pauschale gestellt wird", () => {
    const payload = { figures: { arbeitszimmer: 126_000 } as Figures, jahrespauschale: 126_000 };
    const beleganteil = beleganteilAmArbeitszimmer(payload.figures, payload.jahrespauschale);
    expect(beleganteil).toBe(0);
    const ergebnis = arbeitszimmerVergleich({ jahr: 2024, beleganteil, monateMitMittelpunkt: GANZJAHR });
    expect(ergebnis).toMatchObject({ art: "ganzjahr", differenz: -126_000 });
  });
});
