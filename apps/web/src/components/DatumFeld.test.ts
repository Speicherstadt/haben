import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";

describe("DatumFeld", () => {
  it("verbindet das Feld über Field mit Name, Hinweis und Fehler", () => {
    const html = renderToStaticMarkup(
      createElement(() =>
        Field({
          label: "Leistung von",
          hint: "Leer gilt das Belegdatum",
          error: "Trage ein Datum ein.",
          children: (control) => createElement(DatumFeld, { ...control, value: "2026-12-01", onChange: () => {} }),
        }),
      ),
    );
    const labelFor = /<label[^>]*\sfor="([^"]*)"/.exec(html)?.[1];
    const inputId = /<input[^>]*\sid="([^"]*)"/.exec(html)?.[1];
    const invalid = /<input[^>]*\saria-invalid="([^"]*)"/.exec(html)?.[1];
    const describedBy = /<input[^>]*\saria-describedby="([^"]*)"/.exec(html)?.[1];
    expect(labelFor).toBeTruthy();
    expect(labelFor).toBe(inputId);
    expect(invalid).toBe("true");
    expect(describedBy).toContain("-hint");
    expect(describedBy).toContain("-error");
  });

  it("zeigt das × nur, wenn ein Wert steht und das Feld optional ist", () => {
    const wert = renderToStaticMarkup(createElement(DatumFeld, { value: "2026-12-01", onChange: () => {} }));
    expect(wert).toContain('aria-label="Datum leeren"');

    const leer = renderToStaticMarkup(createElement(DatumFeld, { value: "", onChange: () => {} }));
    expect(leer).not.toContain("Datum leeren");
    expect(leer.match(/<button/g)).toHaveLength(1);
    expect(leer).toContain('aria-label="Kalender öffnen"');

    const pflicht = renderToStaticMarkup(createElement(DatumFeld, { value: "2026-12-01", required: true, onChange: () => {} }));
    expect(pflicht).not.toContain("Datum leeren");
    expect(pflicht).toMatch(/<input[^>]*\srequired=""/);

    const gesperrt = renderToStaticMarkup(createElement(DatumFeld, { value: "2026-12-01", disabled: true, onChange: () => {} }));
    expect(gesperrt).not.toContain("Datum leeren");
    expect(gesperrt).toMatch(/<input[^>]*\sdisabled=""/);

    const schreibgeschuetzt = renderToStaticMarkup(createElement(DatumFeld, { value: "2026-12-01", readOnly: true, onChange: () => {} }));
    expect(schreibgeschuetzt).not.toContain("Datum leeren");
    expect(schreibgeschuetzt).toMatch(/<input[^>]*\sreadonly=""/);
  });

  it("zeigt das Datum deutsch und schickt es mit name als JJJJ-MM-TT", () => {
    const html = renderToStaticMarkup(
      createElement(DatumFeld, { value: "2026-12-01", name: "datum", min: "2026-01-01", max: "2026-12-31", "aria-label": "Leistung von", onChange: () => {} }),
    );
    expect(html).not.toContain('type="date"');
    expect(html).toMatch(/<input type="hidden" name="datum" value="2026-12-01"\/>/);
    expect(html).toMatch(/<input[^>]*aria-label="Leistung von"[^>]*value="01.12.2026"|<input[^>]*value="01.12.2026"[^>]*aria-label="Leistung von"/);
  });

  it("gibt ein unkontrolliertes Feld mit defaultValue wieder", () => {
    const html = renderToStaticMarkup(createElement(DatumFeld, { name: "foundedOn", defaultValue: "2019-04-01" }));
    expect(html).toContain('value="2019-04-01"');
    expect(html).toContain('aria-label="Datum leeren"');
  });
});
