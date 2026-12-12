import { describe, expect, it } from "vitest";
import { belegEinordnung } from "./beleg-einordnung.ts";

/*
 * Beleg oder nicht (#3007): Die Vertragsbestätigung eines Versorgers kündigt den ersten Abschlag an und rechnet nichts
 * ab; der Mietvertrag ohne Beträge ist die Gegenprobe, die grün bleiben muss. Geprüft wird die Entscheidung selbst, die
 * Antwort des Modells ist hier gestellt.
 */

describe("Vertragsbestätigung und Vertragsnummer (#3007)", () => {
  it("eine angekündigte Zahlung ohne Rechnungsnummer ist kein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: null,
      vertragsnummer: "408 416 568",
    });
    expect(einordnung.keinBeleg).toBe(true);
    expect(einordnung.rechnungsnummer).toBe("");
  });

  it("steht die Vertragsnummer im Feld Rechnungsnummer, fällt sie weg und das Dokument ist kein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "408 416 568 579 201 50",
      vertragsnummer: "40841656857920150",
    });
    expect(einordnung.keinBeleg).toBe(true);
    expect(einordnung.rechnungsnummer).toBe("");
  });

  it("eine Abschlagsrechnung mit eigener Rechnungsnummer bleibt ein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "2026-0815",
      vertragsnummer: "408 416 568",
    });
    expect(einordnung.keinBeleg).toBe(false);
    expect(einordnung.rechnungsnummer).toBe("2026-0815");
  });

  it("der Mietvertrag ohne Beträge bleibt kein Beleg", () => {
    expect(belegEinordnung({ keinBeleg: true, kuenftigeForderung: false }).keinBeleg).toBe(true);
  });

  it("eine Rechnung ohne die neuen Felder bleibt, wie sie war", () => {
    const einordnung = belegEinordnung({ rechnungsnummer: "R-1042" });
    expect(einordnung.keinBeleg).toBe(false);
    expect(einordnung.rechnungsnummer).toBe("R-1042");
  });

  it("eine echte Rechnungsnummer bleibt neben einer anderen Vertragsnummer stehen", () => {
    const einordnung = belegEinordnung({ kuenftigeForderung: false, rechnungsnummer: "R-1042", vertragsnummer: "408 416 568" });
    expect(einordnung).toEqual({ keinBeleg: false, rechnungsnummer: "R-1042" });
  });
});
