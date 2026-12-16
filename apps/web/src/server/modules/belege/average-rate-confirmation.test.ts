import { describe, expect, it } from "vitest";
import { confirmationAfterChange } from "./average-rate-confirmation.ts";

// Der Haken § 24 (#696) ist eine Spalte ohne Satz. Der Server hält ihn nur, solange er zum eigenen Satz passt
describe("Bestätigung § 24 nach einer Änderung am Beleg", () => {
  const date = "2026-09-15";
  const previous = { applies: true, rates: [1900, 780], date, reverseCharge: null };
  it("bleibt, wenn der eigene Satz bleibt", () => {
    expect(confirmationAfterChange(previous, { applies: true, rates: [1900, 780], date, reverseCharge: null })).toBe(true);
  });
  it("fällt weg, wenn sich der eigene Satz ändert und der Haken nur mitkommt: 7,8 % bestätigt, dann 20 %", () => {
    expect(confirmationAfterChange(previous, { applies: true, rates: [1900, 2000], date, reverseCharge: null })).toBe(false);
  });
  it("gilt, wenn die Eingabe den Satz nennt, dem er gilt", () => {
    expect(confirmationAfterChange(previous, { applies: true, rates: [2000], date, reverseCharge: null, forRate: 2000 })).toBe(true);
    expect(confirmationAfterChange(previous, { applies: true, rates: [2000], date, reverseCharge: null, forRate: 780 })).toBe(false);
  });
  it("ein neu gesetzter Haken gilt, auch ohne Satz in der Eingabe", () => {
    expect(confirmationAfterChange({ ...previous, applies: false }, { applies: true, rates: [2000], date, reverseCharge: null })).toBe(true);
  });
  it("ohne eigenen Satz gibt es keinen Haken", () => {
    expect(confirmationAfterChange(previous, { applies: true, rates: [1900, 700], date, reverseCharge: null })).toBe(false);
  });
  it("ein anderes Datum, das den eigenen Satz ändert, nimmt den Haken: 16 % in 2026 bestätigt, dann im 2. Halbjahr 2020", () => {
    expect(confirmationAfterChange({ ...previous, rates: [1600] }, { applies: true, rates: [1600, 780], date: "2020-11-10", reverseCharge: null })).toBe(false);
  });
});
