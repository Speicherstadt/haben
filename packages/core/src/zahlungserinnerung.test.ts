import { describe, expect, it } from "vitest";
import { ERINNERUNG_TAGE_VORGABE, type ErinnerungFakten, erinnerungFaellig, erinnerungHindernis } from "./zahlungserinnerung.ts";

const HEUTE = "2026-10-15";
const FREI: ErinnerungFakten = {
  documentType: null,
  currency: "EUR",
  paymentMethod: "ueberweisung",
  abgetreten: false,
  gesperrtBis: null,
  empfaenger: "buchhaltung@nordwerk.example",
  umsaetzeBis: "2026-10-14",
  eingangWartet: false,
};
const hindernis = (fakten: Partial<ErinnerungFakten>) => erinnerungHindernis({ ...FREI, ...fakten }, HEUTE);

describe("Zahlungserinnerung vorbereiten (#4064)", () => {
  it("ist dran, sobald die eingestellten Tage nach der Fälligkeit um sind", () => {
    expect(ERINNERUNG_TAGE_VORGABE).toBe(7);
    expect(erinnerungFaellig("2026-10-09", 7, HEUTE)).toBe(false);
    expect(erinnerungFaellig("2026-10-08", 7, HEUTE)).toBe(true);
    expect(erinnerungFaellig("2026-10-14", 1, HEUTE)).toBe(true);
    expect(erinnerungFaellig("2026-10-15", 1, HEUTE)).toBe(false);
  });

  it("lässt eine Rechnung ohne Hindernis durch", () => {
    expect(hindernis({})).toBeNull();
  });

  it.each([
    ["wartende Zahlung", { eingangWartet: true }, /Zahlungseingang/],
    ["Ausnahme", { gesperrtBis: "2026-10-31" }, /31\.10\.2026/],
    ["Konto nicht im Bankabgleich", { umsaetzeBis: null }, /Bankabgleich/],
    ["Konto lange nicht abgerufen", { umsaetzeBis: "2026-10-11" }, /11\.10\.2026/],
    ["nie aus Haben gesendet", { empfaenger: null }, /nicht per E-Mail/],
    ["Fremdwährung", { currency: "USD" }, /USD/],
    ["abgetreten", { abgetreten: true }, /abgetreten/],
    ["Lastschrift", { paymentMethod: "lastschrift" as const }, /Lastschrift/],
    ["schon bezahlt ausgestellt", { paymentMethod: "bereits_bezahlt" as const }, /bereits bezahlt/],
  ])("hält an: %s", (_, fakten, grund) => {
    expect(hindernis(fakten)).toMatch(grund);
  });

  it("nimmt Umsätze bis vor drei Tagen als aktuell", () => {
    expect(hindernis({ umsaetzeBis: "2026-10-12" })).toBeNull();
  });
});
