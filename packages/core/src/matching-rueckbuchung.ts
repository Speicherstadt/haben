// Zahlungseingänge erkennen, die ihr Konto wieder zurückgebucht hat, für die Zuordnung ohne Klick (matching-eindeutig.ts)

import { istRueckgabe } from "./lastschrift-abgleich.ts";
import { compact, purposeContainsNumber } from "./matching-text.ts";
import { type MatchTransaction, type OpenItem, transactionHasReference } from "./matching.ts";

/** Abgang eines Kontos mit dem, was über den Umsatz hinaus für die Frage zählt, ob er eine Zahlung zurückholt */
export interface Abgang extends MatchTransaction {
  /** Noch nicht zugeordnet: Niemand hat gesagt, wofür das Geld abging */
  offen: boolean;
  /** Zahlungsdienstleister des Kontos („etsy“). Bei manchen steht er selbst bei jedem Umsatz als Gegenpartei */
  anbieter: string | null;
}

const nenntRechnung = (abgang: Abgang, item: OpenItem): boolean =>
  [item.number, item.paymentReference ?? "", ...(item.orderReferences ?? [])].some((nummer) => purposeContainsNumber(abgang.purpose, nummer, "alphanumeric")) ||
  (item.references?.some((referenz) => transactionHasReference(abgang, referenz)) ?? false);

/** Name ohne Groß- und Kleinschreibung, Leer- und Satzzeichen; Umlaute bleiben, Müller ist nicht Möller */
const nurBuchstaben = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function gleicheGegenpartei(abgang: Abgang, eingang: MatchTransaction): boolean {
  const iban = compact(abgang.counterpartyIban ?? "");
  if (iban !== "" && iban === compact(eingang.counterpartyIban ?? "")) return true;
  const name = nurBuchstaben(abgang.counterpartyName);
  return name !== "" && name === nurBuchstaben(eingang.counterpartyName) && !(abgang.anbieter && name.startsWith(abgang.anbieter));
}

/** Ob der Text eine dieser Nummern nennt; kurze stehen zu leicht zufällig da, etwa 1001 in „10.01.“ */
const nenntEine = (purpose: string, nummern: readonly string[]): boolean =>
  nummern.some((nummer) => compact(nummer).length >= 5 && purposeContainsNumber(purpose, nummer, "alphanumeric"));

/**
 * Ob der Abgang die Zahlung `eingang` zur Rechnung `item` zurückholen kann (Rücklastschrift, Rückbuchung, volle
 * Erstattung). Beide stehen auf demselben Konto, der Abgang am selben Tag oder später und über denselben Betrag; bei
 * einer Rückgabe darf er höher sein, weil die Bank ihr Entgelt oft in derselben Summe abbucht. Dazu nennt er die
 * Rechnung, oder er geht an den Zahler und niemand hat ihn bisher zugeordnet; nennt er dabei eine der
 * `anderenRechnungen`, gehört er zu der.
 */
export function kannZurueckholen(abgang: Abgang, eingang: MatchTransaction, item: OpenItem, andereRechnungen: readonly string[] = []): boolean {
  if (abgang.bookingDate < eingang.bookingDate || abgang.amount > -eingang.amount) return false;
  if (abgang.amount < -eingang.amount && !istRueckgabe(abgang)) return false;
  if (nenntRechnung(abgang, item)) return true;
  return abgang.offen && gleicheGegenpartei(abgang, eingang) && !nenntEine(abgang.purpose, andereRechnungen);
}

const nachTag = (a: MatchTransaction, b: MatchTransaction) => a.bookingDate.localeCompare(b.bookingDate);

/**
 * Welche der Zahlungen zu einer Rechnung auf einem Konto wieder weg sind; `trifft` sagt, welche ein Abgang meinen kann.
 * Eine Erstattung gleicht eine Zahlung aus, die letzte vor ihr: Von zwei Zahlungen, deren eine zurückging, bleibt die
 * erste. Bei einer Rückgabe der Bank kann ebenso gut die erste geplatzt und die zweite ihr Ersatz sein. Dann zählt keine,
 * das entscheidet eine Person.
 */
export function zurueckgeholteZahlungen<E extends MatchTransaction, A extends Abgang>(
  zahlungen: readonly E[],
  abgaenge: readonly A[],
  trifft: (abgang: A, zahlung: E) => boolean,
): Set<E> {
  const weg = new Set<E>();
  for (const abgang of abgaenge.toSorted(nachTag)) {
    const gemeint = zahlungen.filter((zahlung) => !weg.has(zahlung) && trifft(abgang, zahlung)).toSorted(nachTag);
    for (const zahlung of istRueckgabe(abgang) ? gemeint : gemeint.slice(-1)) weg.add(zahlung);
  }
  return weg;
}
