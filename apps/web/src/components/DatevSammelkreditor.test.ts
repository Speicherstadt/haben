import { describe, expect, it } from "vitest";
import { sammelkreditorZumSpeichern } from "./DatevSammelkreditor.ts";

describe("DATEV-Karte: Sammelkreditor beim Speichern (#1439)", () => {
  it("schickt ohne Personenkonten keinen mit: Das Feld ist dann ausgeblendet, der getippte Wert gilt nicht", () => {
    expect(sammelkreditorZumSpeichern(null, "99990", null)).toBeUndefined();
    expect(sammelkreditorZumSpeichern(null, "99990", 70000)).toBeUndefined();
    expect(sammelkreditorZumSpeichern(null, "", 70000)).toBeUndefined();
  });

  it("schickt mit Personenkonten die getippte Nummer, leer als null, bei ungültiger Eingabe den gespeicherten", () => {
    expect(sammelkreditorZumSpeichern(2026, "99990", null)).toBe(99990);
    expect(sammelkreditorZumSpeichern(2026, "", 70000)).toBeNull();
    // Die Prüfung im Formular meldet den Fehler am Feld, bevor gespeichert wird
    expect(sammelkreditorZumSpeichern(2026, "12345", 70000)).toBe(70000);
  });
});
