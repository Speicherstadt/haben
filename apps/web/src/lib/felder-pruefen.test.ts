import { afterEach, describe, expect, it, vi } from "vitest";
import { eingabeFehler, type FeldRegeln, felderPruefen, fehlerNachEreignis } from "./felder-pruefen.ts";

/** Ein Feld mit genau dieser verletzten Regel; die übrigen Eigenschaften wie am Element */
const feld = (regel: keyof ValidityState, eigenschaften: Partial<FeldRegeln> = {}): FeldRegeln => ({
  type: "text",
  ...eigenschaften,
  validity: { valid: false, [regel]: true },
});

describe("eingabeFehler: Meldung am Feld statt Browser-Blase", () => {
  it.each([
    [feld("valueMissing"), "Erinnerungen an fehlt."],
    [feld("valueMissing", { type: "checkbox" }), "Erinnerungen an fehlt."],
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
    [feld("stepMismatch", { type: "number", step: "5" }), "Geschäftsjahr muss ein Vielfaches von 5 sein."],
  ])("Zahlen und Formen: %o → %s", (regeln, meldung) => {
    expect(eingabeFehler(regeln, "Geschäftsjahr")).toBe(meldung);
  });

  it.each([
    [feld("rangeOverflow", { type: "date", max: "2026-12-12" }), "Leistungsdatum ist ungültig."],
    [feld("rangeUnderflow", { type: "date", min: "2026-01-01" }), "Leistungsdatum ist ungültig."],
    [feld("badInput", { type: "date" }), "Leistungsdatum ist ungültig."],
  ])("Grenzen und Schritt als Zahl nur an Zahlenfeldern: %o → %s", (regeln, meldung) => {
    expect(eingabeFehler(regeln, "Leistungsdatum")).toBe(meldung);
  });

  it("schweigt, wenn die Angabe stimmt", () => {
    expect(eingabeFehler({ type: "text", validity: { valid: true } }, "Name")).toBeNull();
  });

  it("schweigt bei einem eigenen Fehler des Felds, den es selbst zeigt (DatumFeld)", () => {
    expect(eingabeFehler(feld("customError"), "Datum")).toBeNull();
  });
});

describe("fehlerNachEreignis: Meldung folgt nur dem Feld, das sie ausgelöst hat", () => {
  const leer = { tagName: "TEXTAREA", ...feld("valueMissing") };
  const gefuellt = { tagName: "TEXTAREA", type: "textarea", validity: { valid: true } };

  it("behält die Meldung, wenn ein Knopf im selben Feld den Fokus abgibt (Platzhalter-Menü)", () => {
    expect(fehlerNachEreignis("Text fehlt.", { tagName: "BUTTON" }, leer, "Text")).toBe("Text fehlt.");
  });

  it("behält die Meldung, wenn ein anderes Eingabefeld im selben Feld gültig ist (Suche im Auswahlblatt)", () => {
    expect(fehlerNachEreignis("Text fehlt.", gefuellt, leer, "Text")).toBe("Text fehlt.");
  });

  it("prüft das gemeldete Feld neu, sobald eine Meldung steht", () => {
    expect(fehlerNachEreignis("Text fehlt.", leer, leer, "Text")).toBe("Text fehlt.");
    expect(fehlerNachEreignis("Text fehlt.", gefuellt, gefuellt, "Text")).toBeNull();
  });

  it("meldet vor dem ersten Absenden nichts beim Tippen", () => {
    expect(fehlerNachEreignis(null, leer, null, "Text")).toBeNull();
  });
});

/** Ein Feld ohne DOM: nur, was ungueltigeFelder, sichtbaresFeld und fokusAufFehler lesen */
function eingabe(gueltig: boolean) {
  return {
    willValidate: true,
    checkValidity: () => gueltig,
    dispatchEvent: vi.fn(),
    getAttribute: (name: string) => (name === "aria-invalid" && !gueltig ? "true" : null),
    closest: () => null,
    focus: vi.fn(),
  };
}
const bereich = (felder: ReturnType<typeof eingabe>[]) => ({ querySelectorAll: () => felder }) as unknown as HTMLElement;

// flushSync gibt in der Laufzeit von redact (Browser und Vitest) seinen Rückgabewert nicht zurück
describe("felderPruefen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("setzt den Fokus aufs erste ungültige Feld und meldet false", () => {
    const erstes = eingabe(false);
    vi.stubGlobal("document", { activeElement: erstes });
    expect(felderPruefen(bereich([eingabe(true), erstes, eingabe(false)]))).toBe(false);
    expect(erstes.focus).toHaveBeenCalledOnce();
  });

  it("meldet true, wenn alle Felder stimmen", () => {
    vi.stubGlobal("document", { activeElement: null });
    expect(felderPruefen(bereich([eingabe(true)]))).toBe(true);
  });
});
