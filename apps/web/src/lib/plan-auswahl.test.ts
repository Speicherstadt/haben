import { describe, expect, it } from "vitest";
import { MAX_UEBERNOMMEN, planExportAdresse, planSucheAusAbfrage } from "./plan-auswahl.ts";

/* Auswahl der Planung für Seite und Export (#1611): dieselbe Adresse ergibt denselben Vorschlag */

const NOTAR = "sonstigeKosten|vorjahr|0b0e7c1a-5d1f-4a53-9f0e-3a4a7d1c2b11";
const abfrage = (adresse: string) => new URL(adresse, "http://localhost").searchParams;

describe("Adresse des Exports der Planung", () => {
  it("nennt das Jahr immer, Vorgaben nur, wenn es sie gibt", () => {
    expect(planExportAdresse("csv", 2027, {})).toBe("/api/auswertungen/planung/csv?jahr=2027");
    expect(planExportAdresse("pdf", 2027, { regler: 0, zeile: "raum" })).toBe("/api/auswertungen/planung/pdf?jahr=2027");
  });

  it("ergibt als Abfrage dieselben Vorgaben und dasselbe Übernommene", () => {
    const suche = { regler: -250, verteilung: "gleichmaessig" as const, uebernommen: [NOTAR, "neutralAufwand|vorjahr|"] };
    expect(planSucheAusAbfrage(abfrage(planExportAdresse("pdf", 2027, suche)))).toEqual({ jahr: 2027, ...suche });
    expect(planSucheAusAbfrage(abfrage(planExportAdresse("csv", 2027, {})))).toEqual({ jahr: 2027, uebernommen: [] });
  });

  it.each([
    ["ohne Jahr", "regler=500"],
    ["kein Jahr", "jahr=zweitausend"],
    ["Jahr zu früh", "jahr=1990"],
    ["Regler über der Grenze", "jahr=2027&regler=100001"],
    ["Regler keine ganze Zahl", "jahr=2027&regler=1.5"],
    ["leerer Regler", "jahr=2027&regler="],
    ["fremde Verteilung", "jahr=2027&verteilung=zufall"],
    ["kein Schlüssel", "jahr=2027&uebernommen=notar"],
    [
      "zu viel übernommen",
      `jahr=2027&${Array<string>(MAX_UEBERNOMMEN + 1)
        .fill("uebernommen=raum%7Cvorjahr%7C")
        .join("&")}`,
    ],
  ])("%s: ergibt null", (_, text) => {
    expect(planSucheAusAbfrage(new URLSearchParams(text))).toBeNull();
  });
});
