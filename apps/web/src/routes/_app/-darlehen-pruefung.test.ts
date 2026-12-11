import { describe, expect, it } from "vitest";
import { darlehenFehler } from "./-darlehen-pruefung.ts";

// #1270: „Darlehen anlegen“ prüft beim Absenden und meldet am Feld, statt still abzubrechen
describe("Prüfung beim Anlegen eines Darlehens", () => {
  it("meldet eine nicht lesbare oder negative Restschuld", () => {
    for (const restschuld of ["12€50", "abc"])
      expect(darlehenFehler({ name: "Hausbank", restschuld, stichtag: "" }).restschuld, restschuld).toBe("Restschuld ist kein gültiger Betrag.");
    expect(darlehenFehler({ name: "Hausbank", restschuld: "-100", stichtag: "" }).restschuld).toBe("Restschuld darf nicht negativ sein.");
  });

  it("nimmt eine leere Restschuld (neues Darlehen) und lesbare Beträge an", () => {
    for (const restschuld of ["", "  ", "25.000,00", "12,50", "0"])
      expect(darlehenFehler({ name: "Hausbank", restschuld, stichtag: "2026-01-01" }).restschuld, restschuld).toBeNull();
  });

  it("verlangt einen Namen", () => {
    expect(darlehenFehler({ name: "  ", restschuld: "", stichtag: "" }).name).toBe("Name fehlt.");
    expect(darlehenFehler({ name: "Hausbank", restschuld: "", stichtag: "" }).name).toBeNull();
  });

  // Der Server lehnt eine Restschuld ohne Stichtag ab (bank/darlehen.ts, createLoan); das gehört ans Feld, nicht in die Meldung danach
  it("verlangt zu einer Restschuld über 0 den Stichtag", () => {
    expect(darlehenFehler({ name: "Hausbank", restschuld: "25.000,00", stichtag: "" }).stichtag).toBe("Stichtag der Restschuld fehlt.");
    expect(darlehenFehler({ name: "Hausbank", restschuld: "25.000,00", stichtag: "2026-01-01" }).stichtag).toBeNull();
    for (const restschuld of ["", "0", "12€50"]) expect(darlehenFehler({ name: "Hausbank", restschuld, stichtag: "" }).stichtag, restschuld).toBeNull();
  });
});
