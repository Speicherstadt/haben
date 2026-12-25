/**
 * Angaben, an denen Haben die Richtung eines Umsatzes erkennt (#521), jede aus einem Format, das es gibt: DBIT und CRDT
 * (ISO 20022, `CreditDebitCode`), D und C (SWIFT MT940, Feld 61), Debit und Credit (englische Exporte), S und H
 * (DATEV, „Soll/Haben-Kennzeichen“), Soll und Haben (PayPal, „Auswirkung auf Guthaben“), Ausgang und Eingang (DKB,
 * „Umsatztyp“). Alles andere ist ein Fehler in der Zeile, nie still ein Eingang; auch RD und RC, die Stornos in MT940.
 */
const AUSGANG = ["dbit", "d", "debit", "s", "soll", "ausgang"];
const EINGANG = ["crdt", "c", "credit", "h", "haben", "eingang"];

export function directionOf(value: string): "ausgang" | "eingang" | null {
  const text = value.trim().toLowerCase();
  if (AUSGANG.includes(text)) return "ausgang";
  return EINGANG.includes(text) ? "eingang" : null;
}
