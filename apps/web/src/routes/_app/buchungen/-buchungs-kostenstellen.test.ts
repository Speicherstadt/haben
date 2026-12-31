import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { gewaehlteKennungen, KostenstellenZelle, kostenstellenZurWahl } from "./-buchungs-kostenstellen.tsx";

const laden = { id: "a", dimension: "kost1" as const, code: "LADEN", name: "Laden", archivedAt: null };
const projekt = { id: "b", dimension: "kost2" as const, code: "P1", name: "Projekt", archivedAt: null };
const alt = { id: "c", dimension: "kost1" as const, code: "ALT", name: "Alt", archivedAt: "2026-01-01" };

const zelle = (kostenstellen: Parameters<typeof KostenstellenZelle>[0]["kostenstellen"], r = { kost1Id: "", kost2Id: "" }) =>
  renderToStaticMarkup(createElement(KostenstellenZelle, { r, index: 1, kostenstellen, onChange: () => {} }));

describe("Kostenstellen je Zeile der manuellen Buchung (#4521)", () => {
  it("bietet die Spalte nur mit einer offenen Kostenstelle an", () => {
    expect(kostenstellenZurWahl([])).toBeNull();
    expect(kostenstellenZurWahl([alt])).toBeNull();
    expect(kostenstellenZurWahl([alt, projekt])).toEqual([alt, projekt]);
  });

  it("nennt der Prüfung die Kennungen der gewählten Kostenstellen", () => {
    expect(gewaehlteKennungen({ kost1Id: "a", kost2Id: "b" }, [laden, projekt])).toEqual({ kost1: "LADEN", kost2: "P1" });
    expect(gewaehlteKennungen({ kost1Id: "", kost2Id: "" }, [laden, projekt])).toEqual({ kost1: null, kost2: null });
  });

  it("zeigt beide Felder leer und nennt sie mit ihrer Zeile", () => {
    const html = zelle([laden, projekt]);
    expect(html).toContain('aria-label="Kostenstelle KOST1 Zeile 2"');
    expect(html).toContain('aria-label="KOST2 Zeile 2"');
    expect(html.match(/Ohne Kostenstelle/g)).toHaveLength(2);
  });

  it("zeigt nur das Feld, für das es Kostenstellen gibt, auch ohne archivierte", () => {
    expect(zelle([laden])).toContain('aria-label="Kostenstelle Zeile 2"');
    expect(zelle([laden])).not.toContain("KOST2");
    const nurKost2 = zelle([alt, projekt], { kost1Id: "", kost2Id: "b" });
    expect(nurKost2).toContain('aria-label="Kostenstelle KOST2 Zeile 2"');
    expect(nurKost2).toContain("P1 Projekt");
    expect(nurKost2).not.toContain("KOST1");
  });
});
