// Zahlungseingänge erkennen, die ihr Konto wieder zurückgebucht hat, für die Zuordnung ohne Klick (matching-eindeutig.ts)

import { compact, nenntAndereRechnung, purposeContainsNumber } from "./matching-text.ts";
import { type MatchTransaction, type OpenItem, transactionHasReference } from "./matching.ts";

/** Abgang eines Kontos mit dem, was über den Umsatz hinaus für die Frage zählt, ob er eine Zahlung zurückholt */
export interface Abgang extends MatchTransaction {
  /** Noch nicht zugeordnet: Niemand hat gesagt, wofür das Geld abging */
  offen: boolean;
  /** Zahlungsdienstleister des Kontos („etsy“). Bei manchen steht er selbst bei jedem Umsatz als Gegenpartei */
  anbieter: string | null;
  /** Buchungstext; manche Banken nennen die Rücklastschrift nur dort (Volksbank, CAMT) */
  type?: string | null;
}

const RUECKGABE = /r(ü|ue)ck(lastschrift|belastung|gabe|buchung)|\bretoure|\b(return|reject|reversal|chargeback)\b/i;

/**
 * Ob die Bank oder der Dienstleister die Zahlung zurückgibt, statt dass der Inhaber sie erstattet. „Refund“ nennt so bei
 * einer Bank die Rückgabe einer Lastschrift, beim Zahlungsdienstleister aber jede Erstattung.
 */
function istRueckgabe({ type, purpose, bankReference, anbieter }: Abgang): boolean {
  const text = [type, purpose, bankReference].filter(Boolean).join(" ");
  return RUECKGABE.test(text) || (!anbieter && /\brefund\b/i.test(text));
}

const nenntRechnung = (abgang: Abgang, item: OpenItem, andere: boolean): boolean =>
  [item.number, item.paymentReference ?? "", ...(andere ? [] : (item.orderReferences ?? []))].some((nummer) =>
    purposeContainsNumber(abgang.purpose, nummer, "alphanumeric"),
  ) ||
  (item.references?.some((referenz) => transactionHasReference(abgang, referenz)) ?? false);

/** Name ohne Groß- und Kleinschreibung, Leer- und Satzzeichen; Umlaute bleiben, Müller ist nicht Möller */
const nurBuchstaben = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function gleicheGegenpartei(abgang: Abgang, eingang: MatchTransaction): boolean {
  const iban = compact(abgang.counterpartyIban ?? "");
  if (iban !== "" && iban === compact(eingang.counterpartyIban ?? "")) return true;
  const name = nurBuchstaben(abgang.counterpartyName);
  return name !== "" && name === nurBuchstaben(eingang.counterpartyName) && !(abgang.anbieter && name.startsWith(abgang.anbieter));
}

/**
 * Ob der Abgang die Zahlung `eingang` zur Rechnung `item` zurückholen kann (Rücklastschrift, Rückbuchung, volle
 * Erstattung). Beide stehen auf demselben Konto, der Abgang am selben Tag oder später und über denselben Betrag; bei
 * einer Rückgabe der Bank darf er höher sein, weil sie ihr Entgelt oft in derselben Summe abbucht. Dazu nennt er die
 * Rechnung, oder er geht an den Zahler und niemand hat ihn bisher zugeordnet. Nennt er ausdrücklich eine andere
 * Rechnung, gehört er zu der, auch bei gleicher Bestellnummer.
 */
export function kannZurueckholen(abgang: Abgang, eingang: MatchTransaction, item: OpenItem): boolean {
  if (abgang.bookingDate < eingang.bookingDate || abgang.amount > -eingang.amount) return false;
  if (abgang.amount < -eingang.amount && (abgang.anbieter || !istRueckgabe(abgang))) return false;
  const andere = nenntAndereRechnung(abgang.purpose, item.number, item.orderReferences);
  return nenntRechnung(abgang, item, andere) || (abgang.offen && !andere && gleicheGegenpartei(abgang, eingang));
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
