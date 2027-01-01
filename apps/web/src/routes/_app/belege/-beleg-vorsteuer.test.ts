import type { KleinunternehmerStand } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VorsteuerAnteil } from "../../../components/VorsteuerAnteil.tsx";
import type { DocumentFields } from "./-beleg-felder.ts";
import { documentFigures } from "./-beleg-pruefung.ts";
import { detail, felder, oeffne, stand } from "./-beleg-steuer-testhilfe.ts";
import { vorsteuerWeichtAb } from "./-beleg-vorsteuer.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// Den Vorsteuerabzug entscheidet der Stand am Tag der Leistung (UStAE 15.1 Abs. 5 und 6), auch in der Vorschau des Entwurfs,
// und zwar nach den eingegebenen Daten, noch vor dem Speichern
describe("Vorsteuervorschau nach einem Wechsel zum oder vom Kleinunternehmer", () => {
  // Bis 2025 regelbesteuert, der Haken für 2026 am 10. Januar gespeichert
  const zumKleinunternehmer: KleinunternehmerStand = {
    aenderungen: [
      { date: "2025-01-02", value: false },
      { date: "2026-01-10", value: true },
    ],
    aktuell: true,
  };
  const zurRegelbesteuerung: KleinunternehmerStand = { aenderungen: [{ date: "2026-01-01", value: false, ab: true }], aktuell: false };

  function vorschau(verlauf: KleinunternehmerStand, daten: Partial<Record<"documentDate" | "serviceFrom" | "serviceTo", string>>) {
    const { positionen, steuer } = oeffne([["buero", 10_000, 1_900]], "netto");
    const data = { ...detail(), kleinunternehmer: verlauf.aktuell, kleinunternehmerStand: verlauf } as Detail;
    const { parsed, vorsteuerBeleg } = documentFigures({ ...felder, ...daten } as DocumentFields, stand(positionen, steuer, "netto"), data, false);
    const rows = parsed.map((p, key) => ({ key, taxRate: p.taxRate, net: p.net, tax: p.tax, vorsteuerAnteil: "" }));
    return renderToStaticMarkup(
      createElement(VorsteuerAnteil, { rows, beleg: vorsteuerBeleg, privateShare: 0, asset: false, onChange() {}, onRateChange() {} }),
    );
  }
  const abziehbar = (betrag: string) => new RegExp(`Abziehbare Vorsteuer <strong class="amount">${betrag}\\s€`);

  it("heute Kleinunternehmer, Leistung davor: voller Abzug, der Hinweis nennt den Tag der Leistung", () => {
    for (const daten of [{ documentDate: "2025-12-10" }, { documentDate: "2026-01-15", serviceFrom: "2025-12-01", serviceTo: "2025-12-31" }]) {
      const html = vorschau(zumKleinunternehmer, daten);
      expect(html).toMatch(abziehbar("19,00"));
      expect(html).toContain("Am Tag der Leistung warst du kein Kleinunternehmer. Leer gilt die Firmenvorgabe von 100");
      expect(html).not.toContain("disabled");
    }
  });

  it("heute regelbesteuert, Leistung davor: kein Abzug, das Feld ist gesperrt", () => {
    const html = vorschau(zurRegelbesteuerung, { documentDate: "2026-01-15", serviceTo: "2025-12-20" });
    expect(html).toMatch(abziehbar("0,00"));
    expect(html).toContain("Am Tag der Leistung warst du Kleinunternehmer, deshalb ist kein Vorsteuerabzug möglich.");
    expect(html).toMatch(/<input[^>]*value="0"[^>]*disabled|<input[^>]*disabled[^>]*value="0"/);
  });

  it("Leistung nach dem Wechsel oder noch ohne Datum: wie heute, ohne Zusatz", () => {
    for (const documentDate of ["2026-01-05", ""]) {
      const html = vorschau(zumKleinunternehmer, { documentDate });
      expect(html).toMatch(abziehbar("0,00"));
      expect(html).toContain("Als Kleinunternehmer ist kein Vorsteuerabzug möglich.");
    }
    const html = vorschau(zurRegelbesteuerung, { documentDate: "2026-01-15" });
    expect(html).toMatch(abziehbar("19,00"));
    expect(html).not.toContain("Am Tag der Leistung");
  });

  // DESIGN.md, Abschnitte: „Steuer und Währung“ steht bei abweichendem Anteil offen, sonst sähe niemand den fehlenden Abzug
  it.each([
    ["heute regelbesteuert, Leistung als Kleinunternehmer", zurRegelbesteuerung, { documentDate: "2025-12-20" }, true],
    ["heute Kleinunternehmer, Leistung davor", zumKleinunternehmer, { documentDate: "2026-01-15", serviceTo: "2025-12-31" }, true],
    ["Leistung nach dem Wechsel", zurRegelbesteuerung, { documentDate: "2026-01-15" }, false],
    ["noch ohne Datum", zurRegelbesteuerung, {}, false],
    ["gebucht zählt der gespeicherte Anteil", zurRegelbesteuerung, { documentDate: "2025-12-20", status: "gebucht" }, false],
  ])("öffnet den Abschnitt mit dem Anteil: %s", (_, verlauf, beleg, offen) => {
    const basis = detail();
    const document = { ...basis.document, status: "entwurf", documentDate: null, serviceFrom: null, serviceTo: null, vorsteuerAnteil: null, ...beleg };
    const data = { ...basis, amounts: [], document, kleinunternehmer: verlauf.aktuell, kleinunternehmerStand: verlauf } as unknown as Detail;
    expect(vorsteuerWeichtAb(data)).toBe(offen);
  });
});
