import { describe, expect, it } from "vitest";
import { eingabeFehler, type FeldRegeln } from "./felder-pruefen.ts";

/** Ein Feld mit genau dieser verletzten Regel; die übrigen Eigenschaften wie am Element */
const feld = (regel: keyof ValidityState, eigenschaften: Partial<FeldRegeln> = {}): FeldRegeln => ({
  type: "text",
  ...eigenschaften,
  validity: { valid: false, [regel]: true },
});

describe("eingabeFehler: Meldung am Feld statt Browser-Blase", () => {
  it.each([
    [feld("valueMissing"), "Erinnerungen an fehlt."],
    [feld("valueMissing", { type: "checkbox" }), "Erinnerungen an muss angehakt sein."],
    [feld("typeMismatch", { type: "email" }), "Erinnerungen an ist ungültig."],
    [feld("patternMismatch", { pattern: "#[0-9A-Fa-f]{6}" }), "Erinnerungen an ist ungültig."],
    [feld("tooShort", { minLength: 12 }), "Erinnerungen an muss mindestens 12 Zeichen lang sein."],
    [feld("tooLong", { maxLength: 1000 }), "Erinnerungen an darf höchstens 1000 Zeichen lang sein."],
  ])("%o → %s", (regeln, meldung) => {
    expect(eingabeFehler(regeln, "Erinnerungen an")).toBe(meldung);
  });

  it.each([
    [feld("patternMismatch", { pattern: "[0-9]{4}" }), "Geschäftsjahr muss 4 Ziffern haben."],
    [feld("badInput", { type: "number" }), "Geschäftsjahr muss eine Zahl sein."],
    [feld("rangeUnderflow", { type: "number", min: "2020" }), "Geschäftsjahr muss mindestens 2020 sein."],
    [feld("rangeUnderflow", { type: "number", min: "0" }), "Geschäftsjahr darf nicht negativ sein."],
    [feld("rangeOverflow", { type: "number", max: "2100" }), "Geschäftsjahr darf höchstens 2100 sein."],
    [feld("rangeOverflow", { type: "number", max: "1000000" }), "Geschäftsjahr darf höchstens 1.000.000 sein."],
    [feld("stepMismatch", { type: "number", step: "" }), "Geschäftsjahr muss eine ganze Zahl sein."],
    [feld("stepMismatch", { type: "number", step: "0.01" }), "Geschäftsjahr darf höchstens 2 Nachkommastellen haben."],
  ])("Zahlen und Formen: %o → %s", (regeln, meldung) => {
    expect(eingabeFehler(regeln, "Geschäftsjahr")).toBe(meldung);
  });

  it("schweigt, wenn die Angabe stimmt", () => {
    expect(eingabeFehler({ type: "text", validity: { valid: true } }, "Name")).toBeNull();
  });

  it("schweigt bei einem eigenen Fehler des Felds, den es selbst zeigt (DatumFeld)", () => {
    expect(eingabeFehler(feld("customError"), "Datum")).toBeNull();
  });
});
