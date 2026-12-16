import { roundHalfAwayFromZero, type Cents } from "./money.ts";
import { ACCOUNTS, REVERSE_CHARGE_IN, side, type Kontenrahmen, type PostingLine } from "./posting.ts";

/*
 * Steuer nach § 13b Abs. 1 UStG, die beim Buchen geparkt ist (#2181): Die Leistung wird in einem Monat nach dem
 * Belegmonat ausgeführt, die Steuer entsteht mit dessen Ablauf, wird vorher gezahlt, insoweit mit Ablauf des Monats der
 * Zahlung (§ 13b Abs. 4 Satz 2 UStG, UStAE 13b.12 Abs. 3). Hier stehen der Anteil eines erledigten Betrags und die
 * Umbuchung, die ihn in die Voranmeldung bringt; wann gebucht wird, entscheidet die App.
 *
 * Anders als paidTaxShares: Dort ist die Bemessungsgrundlage einer Zahlung der Betrag ohne die Steuer darin. Bei § 13b
 * zahlt man nur netto (gross = Netto), die Steuer geht ans Finanzamt; jeder Teil ist deshalb einfach anteilig.
 */

/** Gebuchte bzw. umzubuchende Steuer nach § 13b eines Belegs: Bemessungsgrundlage (Kz 46), Steuer (Kz 47), abziehbar (Kz 67) */
export interface Steuer13b {
  base: Cents;
  tax: Cents;
  abziehbar: Cents;
}

/**
 * Anteil an `gesamt`, wenn `erledigt` von `gross` gezahlt, verrechnet oder ausgebucht ist; begrenzt auf 0 bis `gross`.
 * Kumuliert: Der Anteil eines weiteren Ausgleichs ist anteil13b(nachher) − anteil13b(vorher), so ergeben alle zusammen
 * genau den gebuchten Betrag (drei Drittel von 190,00 € sind 63,33 + 63,34 + 63,33 €).
 */
export function anteil13b(gesamt: Steuer13b, gross: Cents, erledigt: Cents): Steuer13b {
  if (gross <= 0) return { base: 0, tax: 0, abziehbar: 0 };
  const teil = Math.max(0, Math.min(gross, erledigt));
  const anteil = (wert: Cents) => roundHalfAwayFromZero((wert * teil) / gross);
  return { base: anteil(gesamt.base), tax: anteil(gesamt.tax), abziehbar: anteil(gesamt.abziehbar) };
}

/**
 * Umbuchung eines Anteils in die Voranmeldung: Soll „Umsatzsteuer in Folgeperiode fällig“ an Haben Umsatzsteuer § 13b mit
 * der Bemessungsgrundlage an dieser Zeile (Kz 46/47), Soll Vorsteuer § 13b an Haben Zwischenkonto (Kz 67). Ein negativer
 * Anteil dreht die Seiten und die Bemessungsgrundlage. Ohne Betrag keine Zeile.
 */
export function steuer13bUmbuchung(anteil: Steuer13b, kontenrahmen: Kontenrahmen): PostingLine[] {
  const a = ACCOUNTS[kontenrahmen];
  const code = REVERSE_CHARGE_IN.eu.code;
  const lines: PostingLine[] = [];
  if (anteil.tax !== 0) lines.push(side(a.ustRcNochNichtEntstanden, anteil.tax, true, code));
  // Ein Rest nur in der Bemessungsgrundlage (Rundung kleiner Teilzahlungen) steht als Zeile ohne Betrag
  if (anteil.tax !== 0 || anteil.base !== 0) lines.push({ ...side(a.ustRc, anteil.tax, false, code), basis: anteil.base });
  if (anteil.abziehbar !== 0) {
    lines.push(side(a.vorsteuerRc, anteil.abziehbar, true, "VSt13b"));
    lines.push(side(a.vorsteuerNochNichtAbziehbar, anteil.abziehbar, false, "VSt13b"));
  }
  return lines;
}
