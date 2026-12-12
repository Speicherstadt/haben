import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { abschnittVon } from "./-beleg-felder.ts";
import { Leistung, notizKurz } from "./-beleg-weitere-angaben.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

describe("Beleg Leistungszeitraum", () => {
  it("zeigt bei gesperrtem Beleg kein Datum-leeren-×", () => {
    const f = {
      fieldsDisabled: true,
      serviceFrom: "2026-11-01",
      setServiceFrom: () => {},
      serviceTo: "2026-11-30",
      setServiceTo: () => {},
      error: () => undefined,
      touch: (fn: (v: string) => void) => fn,
    } as unknown as DocumentFormState;

    const html = renderToStaticMarkup(createElement(Leistung, { f }));
    expect(html).not.toContain('aria-label="Datum leeren"');
    expect(html).toContain('value="01.11.2026"');
    expect(html).toContain('value="30.11.2026"');
  });
});

describe("Abschnitte unter den Positionen (#355)", () => {
  it("nennt im Titel der Notiz ihre erste Zeile, lang gekürzt, leer nichts", () => {
    expect(notizKurz("")).toBe("");
    expect(notizKurz("   ")).toBe("");
    expect(notizKurz("  Jahresabo\nzweite Zeile")).toBe("Jahresabo");
    const lang = "Abo für das Rechenzentrum, bezahlt über die Kreditkarte des Gesellschafters";
    expect(notizKurz(lang)).toBe(`${lang.slice(0, 59).trimEnd()}…`);
    expect(notizKurz(lang).length).toBeLessThanOrEqual(60);
  });

  it("klappt bei einem Fehler den Abschnitt auf, in dem das Feld steht", () => {
    expect(abschnittVon("note")).toBe("notiz");
    for (const feld of ["supplierUstId", "currency", "exchangeRate", "vorsteuerAnteil", "vorsteuer-1900"]) expect(abschnittVon(feld), feld).toBe("steuer");
    for (const feld of ["supplierName", "category", "", undefined]) expect(abschnittVon(feld), String(feld)).toBeNull();
  });
});
