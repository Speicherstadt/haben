import type { PlanZeile } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlanBearbeitung, monatsEingabe, type PlanBearbeitungsAktionen } from "./PlanBearbeitung.tsx";

const zeile = (teil: Partial<PlanZeile> & Pick<PlanZeile, "kostenart">): PlanZeile => ({
  herkunft: "vorjahr",
  herkunftId: null,
  bezeichnung: "",
  basis: [10_000, 20_000],
  betraege: [10_000, 20_000],
  ausgenommen: null,
  ...teil,
});

const aktionen = (): PlanBearbeitungsAktionen => ({
  version: 3,
  regler: 500,
  reglerJeKostenart: { versicherungen: 250 },
  onMonat: vi.fn(),
  onRegler: vi.fn(),
});

describe("Monatswerte und Regler je Kostenart (#1611, PR 6)", () => {
  it("unterscheidet leer von einer echten 0 und meldet ungültige Beträge", () => {
    expect(monatsEingabe("")).toEqual({ betrag: null, fehler: null });
    expect(monatsEingabe("   ")).toEqual({ betrag: null, fehler: null });
    expect(monatsEingabe("0")).toEqual({ betrag: 0, fehler: null });
    expect(monatsEingabe("12,34")).toEqual({ betrag: 1_234, fehler: null });
    expect(monatsEingabe("keine Zahl").fehler).toMatch(/Betrag/);
  });

  it("zeigt je enthaltener Kostenart einen eigenen Regler und die geltenden Monatswerte inklusive Hand-0", () => {
    const zeilen = [
      zeile({ kostenart: "betrieblicheSteuern", basis: [10_000, 10_000], betraege: [10_000, 10_000] }),
      zeile({ kostenart: "versicherungen", basis: [20_000, 20_000], betraege: [20_000, 20_000] }),
      zeile({ kostenart: "versicherungen", herkunft: "hand", basis: null, betraege: [null, 0] }),
    ];
    const html = renderToStaticMarkup(
      createElement(PlanBearbeitung, {
        form: "form43",
        zeilen,
        monate: ["2027-01-01", "2027-02-01"],
        zeile: {
          key: "steuernVersicherungenBeitraege",
          label: "Steuern, Versicherungen, Beiträge",
          art: "zeile",
          jahr: 50_000,
          monate: [30_000, 10_000],
          herkuenfte: ["vorjahr", "hand"],
        },
        aktionen: aktionen(),
        busy: false,
      }),
    );
    expect(html).toContain("Monatswerte bearbeiten");
    expect(html).toContain("Veränderung Betriebliche Steuern in %");
    expect(html).toContain("Veränderung Versicherungen und Beiträge in %");
    expect(html).toContain('value="5"');
    expect(html).toContain('value="2,5"');
    expect(html).toContain('aria-label="Betriebliche Steuern Januar 2027 in €"');
    expect(html).toContain('aria-label="Versicherungen und Beiträge Februar 2027 in €"');
    expect(html).toContain('value="100,00"');
    expect(html).toContain('value="0,00"');
    expect(html).toContain("Von Hand");
    expect(html).toContain("leer zurück zur Vorbelegung");
  });
});
