/**
 * Der Betrag, den die Rückfrage „Beleg buchen?“ nennt (#3005): Gebucht wird der Betrag des Belegs; bei einer Abrechnung
 * ist das der Saldo, nicht die Summe der Positionen. Ohne Abrechnung ist es die Summe der Positionen.
 */
export function buchenBetrag(f: { gross: number | null; abrechnung: unknown; belegBetrag: number | null }): number | null {
  return f.abrechnung ? f.belegBetrag : f.gross;
}
