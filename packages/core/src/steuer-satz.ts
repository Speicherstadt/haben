import { formatDecimal, formatEuro, taxOf, type BasisPoints, type Cents } from "./money.ts";
import { formatTaxRate } from "./tax-rate.ts";

/*
 * Prüfung der Steuer je Satzzeile (#2790, Rest aus #2485): Die ausgewiesene Steuer muss zu Netto × Satz passen.
 *
 * Steht auf einer Rechnung eine Gutschrift oder eine Leistung ohne Umsatzsteuer, wird sie leicht dem Satz der
 * Hauptleistung zugeschlagen. Die Summe stimmt dann (Fall 2 aus #2485: netto −188,61 € zu 19 % mit 9,76 € Steuer), aber
 * die Steuer passt nicht mehr zum Netto: 9,76 € statt 35,84 €. Ohne diese Prüfung fällt das an keiner Stelle auf, und der
 * Betrag liegt auf einem Aufwandskonto, auf das er nicht gehört (die EÜR verschiebt sich).
 *
 * Nur ein Hinweis, keine Sperre: Manche Belege weisen die Steuer je Satz gerundet aus, und ein Beleg, der sie wirklich
 * falsch ausweist, bleibt trotzdem die Grundlage der Buchung. Die Toleranz deckt deshalb die Rundung ab, mit der Zahl der
 * Positionen wachsend (toleranzFuer).
 */

/** Kleinste Toleranz je Zeile: die Rundung auf den Cent, mehr nicht */
export const STEUER_TOLERANZ: Cents = 1;

/**
 * Toleranz je Satzzeile bei einer Steuer, die im Beleg steht. Eine Kasse rundet je Position, die Abweichung wächst also mit
 * der Zahl der Positionen: höchstens ein halber Cent je Position plus die letzte Rundung. Rundet sie die Steuer aus dem
 * Brutto und bildet das Netto als Rest, wirkt der Fehler je Position zweimal, in der Steuer und über das Netto mit dem
 * Satz: höchstens 0,5 × (1 + Satz) Cent je Position. Eine Zeile mit einer Position bleibt bei einem Cent, darunter geht
 * es nicht.
 */
export function toleranzFuer(anzahl: number, satz: BasisPoints = 0): Cents {
  // Abgerundet, weil die Abweichung ganze Cent sind: 24 Positionen zu 19 % ergeben 14,78, also 14 Cent
  const ausBrutto = Math.floor((anzahl * (10_000 + satz) + 10_000) / 20_000);
  return Math.max(STEUER_TOLERANZ, Math.ceil((anzahl + 1) / 2), ausBrutto);
}

/** Eine Betragszeile des Belegs, wie sie die Prüfung liest */
export interface SatzsteuerZeile {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
  /**
   * Steht die Steuer als Betrag im Beleg? Nur dann lässt sie sich mit Netto × Satz vergleichen. Fehlt das Feld, gilt die
   * Zeile als belegt, damit Aufrufer ohne diese Angabe unverändert prüfen.
   */
  ausBeleg?: boolean;
  /** Zahl der Positionen dieses Satzes; ohne Angabe eine */
  anzahl?: number;
}

/** Eine Zeile, deren ausgewiesene Steuer nicht zu Netto × Satz passt */
export interface SteuerAbweichung extends SatzsteuerZeile {
  /** Die Steuer, die Netto × Satz ergibt (kaufmännisch auf den Cent gerundet) */
  erwartet: Cents;
}

/**
 * Die Zeilen, deren ausgewiesene Steuer um mehr als die Rundung von Netto × Satz abweicht. Das Vorzeichen zählt mit: Eine
 * Gutschrift im Satz der Hauptleistung hat ein negatives Netto, ihre Steuer wäre also ebenfalls negativ.
 */
export function steuerWeichtVomSatzAb(zeilen: readonly SatzsteuerZeile[]): SteuerAbweichung[] {
  return zeilen.flatMap((zeile) => {
    // Rechnet Haben die Steuer selbst aus dem Brutto, vergliche die Prüfung Haben mit Haben und fände nur die eigene
    // Rundung; dort gibt es nichts zu melden.
    if (zeile.ausBeleg === false) return [];
    const erwartet = taxOf(zeile.net, zeile.taxRate);
    return Math.abs(zeile.tax - erwartet) > toleranzFuer(zeile.anzahl ?? 1, zeile.taxRate) ? [{ ...zeile, erwartet }] : [];
  });
}

/**
 * Der Hinweis am Beleg je abweichender Zeile: Er stellt den Verdacht voran und nennt die Beträge als Vergleich, damit die
 * gerechnete Zahl nicht als Sollbetrag des Belegs gelesen wird. `steuer` und `erwartet` stehen als Betrag mit Vorzeichen,
 * damit die Richtung sichtbar bleibt. Auf einer 0-%-Zeile entfällt der Rat, sie als solche zu erfassen; dort steht, was
 * sonst zu prüfen ist. Bei einer Fremdwährung stehen die Beträge in ihr, mit dem Code statt €.
 */
export function steuerSatzHinweise(zeilen: readonly SatzsteuerZeile[], waehrung = "EUR"): string[] {
  const betrag = (cents: Cents) => (waehrung === "EUR" ? formatEuro(cents) : `${formatDecimal(cents)}\u00a0${waehrung}`);
  return steuerWeichtVomSatzAb(zeilen).map((zeile) => {
    const rat =
      zeile.taxRate === 0
        ? "Prüfe, ob diese Zeile den richtigen Steuersatz hat, oder ob die Steuer zu einer anderen Zeile gehört."
        : "Steckt ein Betrag mit einem anderen Satz darin, etwa eine Position ohne Umsatzsteuer, erfasse sie als eigene Zeile zu 0 %.";
    return `Steuersatz ${formatTaxRate(zeile.taxRate)}: Prüfe den Steuersatz dieser Zeile. ${rat} Zum Vergleich: ausgewiesen sind ${betrag(zeile.tax)} Steuer, aus Netto ${betrag(zeile.net)} wären es ${betrag(zeile.erwartet)}; der zweite Wert ist gerechnet, nicht vom Beleg.`;
  });
}
