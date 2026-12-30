import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MitarbeiterForm } from "./MitarbeiterForm.tsx";
import { type MitarbeiterWerte, NEUER_MITARBEITER } from "./mitarbeiter-pruefung.ts";

/* Abschnitt „Dienstwagen“ im Mitarbeiterformular (#2293): geprüft wird das Markup, die Werte prüft mitarbeiter-pruefung.test.ts */

const WAGEN = { listenpreis: 42_000_00, antrieb: "verbrenner" as const, entfernungKm: 15, ab: "2026-01-01", bis: null };
const GGF: MitarbeiterWerte = {
  ...NEUER_MITARBEITER,
  art: "ggf",
  vorname: "Erika",
  nachname: "Muster",
  geburtsdatum: "1980-04-12",
  eintritt: "2024-01-01",
  monatsgehalt: 6000_00,
};

const formular = (initial: MitarbeiterWerte) =>
  renderToStaticMarkup(createElement(MitarbeiterForm, { initial, arten: ["ggf", "minijob"], submitLabel: "Speichern", busy: false, onSubmit: () => {} }));

/** Der Abschnitt mit der Überschrift „Dienstwagen“, leer wenn es ihn nicht gibt */
const abschnitt = (html: string) => /<fieldset[^>]*><legend>Dienstwagen<\/legend>.*?<\/fieldset>/s.exec(html)?.[0] ?? "";

describe("Dienstwagen im Mitarbeiterformular (#2293)", () => {
  it("Gesellschafter-Geschäftsführer ohne Dienstwagen: nur das Kästchen, nicht angekreuzt", () => {
    const html = abschnitt(formular(GGF));
    expect(html).toContain("Dienstwagen, auch für private Fahrten");
    expect(html).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(html).not.toContain("Bruttolistenpreis");
  });

  it("mit Dienstwagen: Felder mit den gespeicherten Werten und der Sachbezug je Monat", () => {
    const html = abschnitt(formular({ ...GGF, dienstwagen: WAGEN }));
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    for (const feld of ["Bruttolistenpreis in Euro", "Antrieb", "Entfernung zur ersten Tätigkeitsstätte in km", "Überlassen ab", "Überlassen bis (optional)"])
      expect(html, feld).toContain(`>${feld}</label>`);
    expect(html).toContain('value="42.000,00"');
    expect(html).toContain('value="15"');
    // 1 % von 42.000 € und 15 km × 0,03 %
    expect(html.replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ")).toContain(
      "Sachbezug je Monat: 420,00 € für private Fahrten und 189,00 € für die Fahrten zur ersten Tätigkeitsstätte.",
    );
    expect(html).not.toContain("rechnet Haben");
  });

  it("der Antrieb ist ein Select, kein natives select, und der Zeitraum steht in einer eigenen Zeile nebeneinander (DESIGN.md, Felder)", () => {
    const html = abschnitt(formular({ ...GGF, dienstwagen: WAGEN }));
    expect(html).not.toContain("<select");
    expect(html).toMatch(/role="combobox"[^>]*>(?:<[^>]+>)*Verbrenner/);
    const [, angaben, zeitraum] = html.split('class="form-row cols-2"');
    expect(angaben).toContain("Bruttolistenpreis in Euro");
    expect(angaben).not.toContain("Überlassen");
    expect(zeitraum).toContain(">Überlassen ab</label>");
    expect(zeitraum).toContain(">Überlassen bis (optional)</label>");
  });

  it("ohne Entfernung nennt die Vorschau nur die privaten Fahrten", () => {
    const text = abschnitt(formular({ ...GGF, dienstwagen: { ...WAGEN, entfernungKm: 0 } }))
      .replace(/<[^>]+>/g, "")
      .replace(/\u00a0/g, " ");
    expect(text).toContain("Sachbezug je Monat: 420,00 € für private Fahrten.");
  });

  it("keine Vorschau, solange eine Angabe zum Dienstwagen nicht stimmt, etwa das Ende vor dem Beginn", () => {
    expect(abschnitt(formular({ ...GGF, dienstwagen: { ...WAGEN, bis: "2025-12-31" } }))).not.toContain("Sachbezug je Monat");
    expect(abschnitt(formular({ ...GGF, dienstwagen: { ...WAGEN, ab: "" } }))).not.toContain("Sachbezug je Monat");
  });

  it("Elektro und Hybrid: Hinweis am Antrieb, dass Haben den Fall nicht abrechnet, und keine Vorschau", () => {
    const html = abschnitt(formular({ ...GGF, dienstwagen: { ...WAGEN, antrieb: "elektro" } }));
    expect(html).toContain("Für Elektro- und Plug-in-Hybridfahrzeuge rechnet Haben den Sachbezug noch nicht");
    expect(html).not.toContain("Sachbezug je Monat");
  });

  it("Minijob: der Abschnitt fehlt; ist ein Dienstwagen eingetragen, steht er mit Hinweis da, damit er sich entfernen lässt", () => {
    expect(abschnitt(formular({ ...GGF, art: "minijob" }))).toBe("");
    const html = abschnitt(formular({ ...GGF, art: "minijob", dienstwagen: WAGEN }));
    expect(html).toContain("Einen Dienstwagen im Minijob rechnet Haben nicht ab");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
  });
});
