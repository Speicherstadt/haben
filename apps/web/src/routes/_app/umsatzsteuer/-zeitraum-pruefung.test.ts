import { describe, expect, it } from "vitest";
import { manuellFehler } from "./-zeitraum-pruefung.ts";

// #1270: „Entwurf speichern“ prüft die Kennzahlen von Hand und die Begründung beim Absenden, statt gesperrt zu sein
describe("Prüfung der Voranmeldung von Hand", () => {
  const begruendung = "Zahlung vom 30.09. erst im Oktober zugeordnet";

  it("meldet einen nicht lesbaren Betrag je Kennzahl und nennt sie", () => {
    expect(manuellFehler({ kz81: null, kz86: -50_000 }, begruendung)).toEqual({
      kz81: "Kz 81 ist kein gültiger Betrag.",
      kz86: null,
      reason: null,
    });
  });

  it("hält die Grenze von saveVatDraft ein, ±1.000.000.000,00 € je Kennzahl", () => {
    const zuGross = (kz: number) => `Kz ${kz} muss zwischen -1.000.000.000,00 und 1.000.000.000,00 liegen.`;
    expect(manuellFehler({ kz81: 1_000_000_000_01, kz86: -1_000_000_000_01, kz66: 1_000_000_000_00, kz67: -1_000_000_000_00 }, begruendung)).toEqual({
      kz81: zuGross(81),
      kz86: zuGross(86),
      kz66: null,
      kz67: null,
      reason: null,
    });
  });

  // #1267: saveVatDraft lehnt eine negative Kz 50 ab (im ERiC-Schema GanzzahlNichtNeg), das Feld meldet es vorher
  it("meldet eine negative Kz 50 am Feld, andere Kennzahlen dürfen negativ sein", () => {
    expect(manuellFehler({ kz50: -1, kz81: -1, kz86: 0 }, begruendung)).toEqual({
      kz50: "Kz 50 muss zwischen 0,00 und 1.000.000.000,00 liegen.",
      kz81: null,
      kz86: null,
      reason: null,
    });
    expect(manuellFehler({ kz50: 0 }, begruendung).kz50).toBeNull();
    expect(manuellFehler({ kz50: 1_000_000_000_01 }, begruendung).kz50).toBe("Kz 50 muss zwischen 0,00 und 1.000.000.000,00 liegen.");
  });

  it("verlangt eine Begründung mit mindestens 10 Zeichen", () => {
    expect(manuellFehler({ kz81: 100 }, "zu kurz").reason).toBe("Begründung der Abweichung muss mindestens 10 Zeichen lang sein.");
    expect(manuellFehler({ kz81: 100 }, "  1234567890  ").reason).toBeNull();
  });
});
