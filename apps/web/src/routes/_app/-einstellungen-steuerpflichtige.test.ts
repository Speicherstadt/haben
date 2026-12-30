import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VorauszahlungsFelder, vorauszahlungsHaken } from "./-einstellungen-steuerpflichtige.tsx";

type Firma = Parameters<typeof vorauszahlungsHaken>[0];

const PERSON = { a: { idnr: "65929970489", anrede: "Herrn", vorname: "Max", name: "Muster", geburtsdatum: "1985-04-12" } } as const;

/* Je Steuer, zu der die Fristen Hinweise zeigen, ein Haken zum Abstellen (#1240, #4380) */
describe("Haken „Keine …-Vorauszahlungen festgesetzt“", () => {
  const steuern = (rechtsform: Firma["rechtsform"], einkunftsart: Firma["einkunftsart"], taxpayer: Firma["taxpayer"] = PERSON) =>
    vorauszahlungsHaken({ rechtsform, einkunftsart, taxpayer }).map((h) => h.steuer);

  it("nach Rechtsform und Einkunftsart", () => {
    expect(steuern("einzelunternehmen", "selbstaendig")).toEqual(["Einkommensteuer"]);
    expect(steuern("ek", "gewerbe")).toEqual(["Einkommensteuer", "Gewerbesteuer"]);
    expect(steuern("einzelunternehmen", "gewerbe", {})).toEqual(["Gewerbesteuer"]);
    expect(steuern("gbr", "selbstaendig")).toEqual([]);
    expect(steuern("gbr", "gewerbe")).toEqual(["Gewerbesteuer"]);
    expect(steuern("gmbh", null, {})).toEqual(["Körperschaftsteuer", "Gewerbesteuer"]);
    expect(steuern("ug", null, {})).toEqual(["Körperschaftsteuer", "Gewerbesteuer"]);
  });

  it("zeigt den gespeicherten Stand je Steuer, beide mit dem Hinweis", () => {
    const taxpayer = { keineGewerbesteuerVorauszahlungen: true };
    const haken = vorauszahlungsHaken({ rechtsform: "gmbh", einkunftsart: null, taxpayer });
    const html = renderToStaticMarkup(createElement(VorauszahlungsFelder, { haken, taxpayer }));
    const felder = html.match(/<input[^>]*>/g)!;
    expect(felder.map((f) => /checked/.test(f))).toEqual([false, true]);
    expect(felder.every((f) => f.includes('aria-describedby="keine-vorauszahlungen-hint"'))).toBe(true);
  });
});
