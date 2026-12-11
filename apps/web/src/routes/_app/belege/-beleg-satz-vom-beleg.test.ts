import { describe, expect, it } from "vitest";
import {
  gelesenOhnePosition,
  naechsterSatz,
  ohnePosition,
  ohnePositionFehler,
  satzAendern,
  satzEntfernen,
  type SaetzeVomBeleg,
} from "./-beleg-satz-vom-beleg.ts";

/*
 * Sätze laut Beleg ohne Position (#1975): Die KI liest 7 % mit 7,33 € Steuer, die Positionen haben 19 % („Satz falsch
 * ausgelesen“ im Entwurf).
 */

const stand = (fall: Partial<SaetzeVomBeleg> = {}): SaetzeVomBeleg => ({ zusatz: [700], steuer: { 1900: "", 700: "7,33" }, verworfen: [], ...fall });

describe("Sätze laut Beleg ohne Position", () => {
  it("beim Öffnen steht ein gelesener Satz ohne Beträge als eigene Zeile mit seiner Steuer", () => {
    expect(gelesenOhnePosition({ steuer: { 700: 733, 1900: 100 } }, [1900], false)).toEqual({ zusatz: [1900, 700], steuer: { 700: "7,33" } });
  });

  it("bei § 13b, Erwerb oder gebuchtem Beleg keine Zeile ohne Position", () => {
    expect(gelesenOhnePosition({ steuer: { 700: 733 } }, [1900], true)).toEqual({ zusatz: [], steuer: {} });
    expect(gelesenOhnePosition(null, [1900], false)).toEqual({ zusatz: [], steuer: {} });
  });

  it("eine Zeile ohne Position verschwindet, sobald eine Position ihren Satz hat", () => {
    expect(ohnePosition([700, 0], [1900, 700])).toEqual([0]);
  });

  it("ein gelesener Satz steht als Zeile, sobald keine Position ihn mehr hat, wie nach dem Speichern (Review #2718)", () => {
    // Gelesen 7 %, die Position zu 7 % wird auf 19 % korrigiert
    const { zusatz } = gelesenOhnePosition({ steuer: { 700: 270 } }, [700], false);
    expect(ohnePosition(zusatz, [700])).toEqual([]);
    expect(ohnePosition(zusatz, [1900])).toEqual([700]);
    // Nach dem Speichern hat der Beleg keine Beträge zu 7 % mehr: dieselbe Zeile
    expect(ohnePosition(gelesenOhnePosition({ steuer: { 700: 270 } }, [1900], false).zusatz, [1900])).toEqual([700]);
  });

  it("jeder Satz steht nur einmal, auch wenn er gelesen und angelegt ist", () => {
    expect(ohnePosition([700, 700, 0], [1900])).toEqual([700, 0]);
  });

  it("„Steuersatz vom Beleg“ bietet den ersten Satz an, der noch keine Zeile hat", () => {
    expect(naechsterSatz([1900])).toBe(700);
    expect(naechsterSatz([1900, 700])).toBe(0);
    expect(naechsterSatz([0, 700, 1900])).toBeNull();
  });

  it("Satz auf 19 % geändert: Die Steuer zieht in die Zeile der Positionen, der gelesene Satz gilt als verworfen", () => {
    expect(satzAendern(stand(), 700, 1900, [700])).toEqual({ zusatz: [1900], steuer: { 1900: "7,33" }, verworfen: [700] });
  });

  it("auf einen Satz, der schon eine Steuer laut Beleg trägt, lässt sich nicht ändern", () => {
    const voll = stand({ steuer: { 1900: "7,33", 700: "1,00" } });
    expect(satzAendern(voll, 700, 1900, [700])).toBe(voll);
  });

  it("zurück auf einen verworfenen Satz: Er gilt nicht mehr als verworfen", () => {
    const geaendert = satzAendern(stand({ zusatz: [0], steuer: { 0: "7,33" }, verworfen: [700] }), 0, 700, [700]);
    expect(geaendert.verworfen).toEqual([]);
  });

  it("× entfernt die Zeile; nur ein gelesener Satz fällt beim Speichern aus der Auslesung", () => {
    expect(satzEntfernen(stand(), 700, [700])).toEqual({ zusatz: [], steuer: { 1900: "" }, verworfen: [700] });
    expect(satzEntfernen(stand({ zusatz: [0], steuer: { 0: "1,00" } }), 0, [700]).verworfen).toEqual([]);
  });

  it("ohne Betrag zählt die Zeile nicht, mit Betrag hält sie das Buchen an, Unlesbares nennt sie", () => {
    expect(ohnePositionFehler(700, "")).toBeNull();
    expect(ohnePositionFehler(700, "7,33")).toMatch(/^7\s%\shat keine Position/);
    expect(ohnePositionFehler(700, "sieben")).toBe("Umsatzsteuer laut Beleg ist kein gültiger Betrag.");
  });
});
