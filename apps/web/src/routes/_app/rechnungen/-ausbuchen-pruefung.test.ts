import { describe, expect, it } from "vitest";
import { ausbuchenFehler } from "./-ausbuchen-pruefung.ts";

// #1270: „Ausbuchen“ prüft beim Absenden und meldet am Feld, statt den Knopf zu sperren
describe("Prüfung beim Ausbuchen eines Rests", () => {
  const offen = 59_500;
  const fehler = (betrag: string) => ausbuchenFehler({ betrag, offen, datum: "2026-11-23" }).betrag;

  it("meldet einen fehlenden, nicht lesbaren Betrag, 0, einen negativen und einen über dem offenen Rest", () => {
    expect(fehler("")).toBe("Betrag fehlt.");
    expect(fehler("12€50")).toBe("Betrag ist ungültig.");
    for (const betrag of ["0", "-10"]) expect(fehler(betrag), betrag).toBe("Betrag muss über 0 sein.");
    expect(fehler("595,01")).toBe("Betrag darf nicht über dem offenen Rest von 595,00 liegen.");
  });

  it("nimmt Beträge über 0 bis zum offenen Rest an", () => {
    for (const betrag of ["0,01", "100", "595,00"]) expect(ausbuchenFehler({ betrag, offen, datum: "2026-11-23" }).betrag, betrag).toBeNull();
  });

  it("verlangt das Datum", () => {
    expect(ausbuchenFehler({ betrag: "100", offen, datum: "" }).datum).toBe("Datum fehlt.");
  });

  it("nach offenen Korrekturen nennt die Meldung den Rest nach Korrekturen (#2136)", () => {
    expect(ausbuchenFehler({ betrag: "595,01", offen, datum: "2026-11-23", nachKorrekturen: true }).betrag).toBe(
      "Betrag darf nicht über dem Rest nach Korrekturen von 595,00 liegen.",
    );
  });
});
