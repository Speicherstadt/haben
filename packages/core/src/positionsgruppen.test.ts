import { describe, expect, it } from "vitest";
import { lineSubtotals } from "./gliederung.ts";
import { positionNumbers } from "./positionsgruppen.ts";
import { groupedQuoteLineNumbers } from "./angebotspositionen.ts";

const p = (heading = "", subtotalAfter = false, betrag = 0) => ({ heading, subtotalAfter, betrag });

describe("Nummern der Positionen (#2259)", () => {
  // 1 Anfahrt | 2 Website: 2.1, 2.2 + Zwischensumme | 3 Reisekosten | 4 Hosting: 4.1, 4.2
  const beispiel = [p(), p("Website"), p("", true), p(), p("Hosting"), p()];

  it("zählt ohne Gliederung durch, auch mit Überschriften", () => {
    expect(positionNumbers(beispiel, false)).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("nummeriert gegliedert: oben 1, 2, in der Gruppe 2.1, 2.2; die Zwischensumme schließt die Gruppe", () => {
    expect(positionNumbers(beispiel, true)).toEqual(["1", "2.1", "2.2", "3", "4.1", "4.2"]);
  });

  it("lässt eine Gruppe ohne Zwischensumme bis vor die nächste Überschrift laufen", () => {
    expect(positionNumbers([p("A"), p(), p(), p("B"), p()], true)).toEqual(["1.1", "1.2", "1.3", "2.1", "2.2"]);
  });

  it("lässt eine Zwischensumme ohne Gruppe oben stehen", () => {
    expect(positionNumbers([p(), p("", true), p(), p("A", true), p()], true)).toEqual(["1", "2", "3", "4.1", "5"]);
  });

  it("stellt Abzüge einer Schlussrechnung auf die oberste Ebene, auch hinter einer offenen Gruppe", () => {
    // Die Abzüge hängt der Server ans Ende; sie gehören zu keiner Gruppe
    const abzug = { heading: "", subtotalAfter: false, deductionOf: "abschlag-1" };
    expect(positionNumbers([p(), p("Hosting"), p(), abzug, abzug], true)).toEqual(["1", "2.1", "2.2", "3", "4"]);
  });

  it("zählt eine leere Überschrift nicht als Gruppe", () => {
    expect(positionNumbers([p("  "), p()], true)).toEqual(["1", "2"]);
  });
});

describe("Zwischensumme einer Gruppe (#2259)", () => {
  const lines = [p("", false, 8_000), p("Website", false, 80_000), p("", true, 130_000), p("", true, 12_000)];

  it("zählt ohne Gliederung seit der vorigen Zwischensumme, wie bisher", () => {
    expect(lineSubtotals(lines, (l) => l.betrag)).toEqual([null, null, 218_000, 12_000]);
  });

  it("zählt gegliedert ab der Überschrift ihrer Gruppe", () => {
    expect(lineSubtotals(lines, (l) => l.betrag, undefined, true)).toEqual([null, null, 210_000, 12_000]);
  });
});

describe("Nummern im Angebot mit Gruppen (#2259, #358)", () => {
  const z = (kind: "optional" | "alternative" | null, heading = "", subtotalAfter = false) => ({ kind, heading, subtotalAfter });

  it("hängt den Buchstaben der Alternative an die gegliederte Nummer ihrer Hauptposition", () => {
    const lines = [z(null), z(null, "Website"), z("alternative"), z("optional")];
    expect(groupedQuoteLineNumbers(lines, true)).toEqual(["1", "2.1", "2.1a", "2.2"]);
    expect(groupedQuoteLineNumbers(lines, false)).toEqual(["1", "2", "2a", "3"]);
  });

  it("schließt die Gruppe mit der Zwischensumme hinter der letzten Alternative", () => {
    expect(groupedQuoteLineNumbers([z(null, "Website"), z("alternative", "", true), z(null)], true)).toEqual(["1.1", "1.1a", "2"]);
  });
});
