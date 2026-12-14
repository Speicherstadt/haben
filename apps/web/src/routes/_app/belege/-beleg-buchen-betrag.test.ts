import { describe, expect, it } from "vitest";
import { buchenBetrag } from "./-beleg-buchen-betrag.ts";

/*
 * Die Rückfrage „Beleg buchen?“ nennt die Zahl, die gebucht wird (#3005, Nebenbefund 2): Bei einer Abrechnung ist das der
 * Saldo (der Betrag des Belegs), nicht die Summe der Positionen. Der Dialog las den Formularwert `gross`, also die
 * Kostensumme. Alle Beträge sind erfunden.
 */

describe("Rückfrage Beleg buchen: nennt den gebuchten Betrag", () => {
  it("nennt bei einer Abrechnung den Saldo, nicht die Kostensumme", () => {
    // Kostensumme 1.547,00 €, Saldo und Betrag des Belegs 357,00 €
    expect(buchenBetrag({ gross: 154_700, abrechnung: {}, belegBetrag: 35_700 })).toBe(35_700);
  });

  it("nennt ohne Abrechnung die Summe der Positionen", () => {
    expect(buchenBetrag({ gross: 11_900, abrechnung: null, belegBetrag: 11_900 })).toBe(11_900);
  });

  it("nennt keinen Betrag, solange keiner feststeht", () => {
    expect(buchenBetrag({ gross: null, abrechnung: null, belegBetrag: null })).toBeNull();
  });
});
