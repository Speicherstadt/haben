/**
 * Regelmäßige Abbuchungen im Bankabruf erkennen (#4063), als Vorschlag für einen Dauerbeleg. Feste Regel ohne Schätzung:
 * gleiche Gegenpartei, gleicher Betrag, gleicher Abstand. Angelegt oder gebucht wird daraus nichts.
 */
import { addDays } from "./holidays.ts";
import { compact, words } from "./matching-text.ts";
import { daysBetween } from "./matching.ts";
import type { Cents } from "./money.ts";
import { type Recurrence, recurrenceParts } from "./recurrence.ts";
import { addMonthsAnchored } from "./recurring.ts";

export interface Abbuchung {
  id: string;
  bookingDate: string;
  /** Eingang positiv, Ausgang negativ */
  amount: Cents;
  counterpartyName: string;
  counterpartyIban: string | null;
  /** Bis zu diesem Tag ist das Konto eingelesen; daran zeigt sich, ob die nächste Abbuchung ausgeblieben ist */
  eingelesenBis: string;
}

export interface Abbuchungsreihe {
  /** Gegenpartei, wie „Nicht mehr vorschlagen“ sie sich merkt (gegenparteiSchluessel) */
  schluessel: string;
  /** Name und IBAN aus der letzten Abbuchung */
  counterpartyName: string;
  counterpartyIban: string | null;
  /** Betrag je Abbuchung, positiv */
  amount: Cents;
  recurrence: Recurrence;
  anchorDay: number;
  /** Termin nach der letzten Abbuchung */
  nextDate: string;
  /** Umsätze der Reihe, der letzte zuerst */
  transactionIds: string[];
}

/** Erkannte Abstände mit der nötigen Zahl der Abbuchungen: Bei jährlichen wären drei erst nach zwei Jahren beisammen */
const ABSTAENDE: readonly { recurrence: Recurrence; mindestens: number }[] = [
  { recurrence: "P1M", mindestens: 3 },
  { recurrence: "P3M", mindestens: 3 },
  { recurrence: "P1Y", mindestens: 2 },
];

/**
 * So viele Tage darf eine Abbuchung neben ihrem Termin liegen. Vier, weil auf einen Karfreitag erst der Dienstag nach Ostern
 * als Bankarbeitstag folgt (TARGET-Kalender); Wochenenden brauchen zwei.
 */
const SPIELRAUM_TAGE = 4;

/** Gegenpartei eines Umsatzes: die IBAN, sonst der Name; null ohne beides */
export function gegenparteiSchluessel(tx: Pick<Abbuchung, "counterpartyName" | "counterpartyIban">): string | null {
  const iban = ibanKompakt(tx.counterpartyIban);
  if (iban) return `iban:${iban}`;
  const name = tx.counterpartyName.trim().replace(/\s+/g, " ").toLowerCase();
  return name ? `name:${name}` : null;
}

const ibanKompakt = (iban: string | null) => (iban ?? "").replace(/\s/g, "").toUpperCase() || null;

/** Reihen gleicher Abbuchungen, höchstens eine je Gegenpartei und Betrag, der nächste Termin zuerst */
export function erkenneAbbuchungen(umsaetze: readonly Abbuchung[]): Abbuchungsreihe[] {
  const gruppen = new Map<string, Abbuchung[]>();
  for (const t of umsaetze) {
    const schluessel = gegenparteiSchluessel(t);
    if (t.amount >= 0 || schluessel === null) continue;
    const gruppe = `${schluessel}|${t.amount}`;
    gruppen.set(gruppe, [...(gruppen.get(gruppe) ?? []), t]);
  }
  return [...gruppen.values()]
    .flatMap((gruppe) => reiheAus(gruppe.toSorted((a, b) => b.bookingDate.localeCompare(a.bookingDate) || a.id.localeCompare(b.id))) ?? [])
    .toSorted((a, b) => a.nextDate.localeCompare(b.nextDate) || a.schluessel.localeCompare(b.schluessel) || a.amount - b.amount);
}

/** Die laufende Reihe am Ende gleicher Abbuchungen, die letzte zuerst; null, wenn keine Regel passt oder die nächste ausblieb */
function reiheAus(abbuchungen: readonly Abbuchung[]): Abbuchungsreihe | null {
  const letzte = abbuchungen[0]!;
  for (const { recurrence, mindestens } of ABSTAENDE) {
    const monate = recurrenceParts(recurrence).months!;
    const termin = besterTermin(abbuchungen.slice(0, mindestens), mindestens, monate);
    if (!termin) continue;
    const abweichend = abbuchungen.findIndex((t, i) => Math.abs(verspaetung(t, termin, i * monate)) > SPIELRAUM_TAGE);
    const reihe = abweichend === -1 ? abbuchungen : abbuchungen.slice(0, abweichend);
    if (recurrence === "P1M" && alleVierWochen(reihe)) continue;
    const nextDate = addMonthsAnchored(termin.tag, monate, termin.anchorDay);
    if (letzte.eingelesenBis > addDays(nextDate, SPIELRAUM_TAGE)) return null;
    return {
      schluessel: gegenparteiSchluessel(letzte)!,
      counterpartyName: letzte.counterpartyName.trim(),
      counterpartyIban: ibanKompakt(letzte.counterpartyIban),
      amount: -letzte.amount,
      recurrence,
      anchorDay: termin.anchorDay,
      nextDate,
      transactionIds: reihe.map((t) => t.id),
    };
  }
  return null;
}

/** Termin der letzten Abbuchung und der Tag im Monat, auf den die Reihe fällt (31 = Monatsende) */
interface Termin {
  tag: string;
  anchorDay: number;
}

/** Tage, die eine Abbuchung nach ihrem Termin kam (negativ: davor); `monate` zählt vom Termin der letzten Abbuchung zurück */
function verspaetung(t: Abbuchung, termin: Termin, monate: number): number {
  const soll = addMonthsAnchored(termin.tag, -monate, termin.anchorDay);
  return t.bookingDate < soll ? -daysBetween(t.bookingDate, soll) : daysBetween(t.bookingDate, soll);
}

/**
 * Der Termin, neben dem alle genannten Abbuchungen im Spielraum liegen und zu dem sie am besten passen; null, wenn es keinen
 * gibt. Eine Abbuchung vor dem Termin wiegt dreifach: Fällt er auf ein Wochenende, bucht die Bank danach, selten davor.
 */
function besterTermin(abbuchungen: readonly Abbuchung[], mindestens: number, monate: number): Termin | null {
  if (abbuchungen.length < mindestens) return null;
  const moeglich = termineUm(abbuchungen[0]!.bookingDate).flatMap((termin) => {
    const abstaende = abbuchungen.map((t, i) => verspaetung(t, termin, i * monate));
    if (abstaende.some((tage) => Math.abs(tage) > SPIELRAUM_TAGE)) return [];
    return [{ termin, strafe: abstaende.reduce((summe, tage) => summe + (tage < 0 ? -3 * tage : tage), 0) }];
  });
  return moeglich.toSorted((a, b) => a.strafe - b.strafe || a.termin.anchorDay - b.termin.anchorDay)[0]?.termin ?? null;
}

/** Alle Termine im Spielraum um einen Tag; ein Monatsletzter kann auch für einen späteren Ankertag stehen (28.02. für den 31.) */
function termineUm(datum: string): Termin[] {
  return Array.from({ length: 2 * SPIELRAUM_TAGE + 1 }, (_, i) => addDays(datum, i - SPIELRAUM_TAGE)).flatMap((tag) => {
    const tagImMonat = Number(tag.slice(8));
    const letzterTag = addDays(tag, 1).endsWith("-01") ? 31 : tagImMonat;
    return Array.from({ length: letzterTag - tagImMonat + 1 }, (_, i) => ({ tag, anchorDay: tagImMonat + i }));
  });
}

/** Alle 28 Tage statt monatlich: Drei solche Abbuchungen liegen noch im Spielraum, der Abstand wäre aber falsch */
function alleVierWochen(reihe: readonly Abbuchung[]): boolean {
  return daysBetween(reihe[0]!.bookingDate, reihe.at(-1)!.bookingDate) <= 28 * (reihe.length - 1);
}

/** Ein bestehender Dauerbeleg, soweit er einen Vorschlag überflüssig macht */
export interface BestehenderDauerbeleg {
  /** Brutto je Termin */
  amount: Cents;
  /** Lieferant der Vorlage und Name seines Kontakts */
  namen: readonly string[];
  iban: string | null;
}

/**
 * Ob es zu der Reihe schon einen Dauerbeleg gibt: gleicher Betrag und dieselbe IBAN oder ein gemeinsames Wort im Namen. Bei
 * gleichem Betrag reicht das; ein doppelter Dauerbeleg wäre schlimmer als ein fehlender Vorschlag.
 */
export function dauerbelegPasstZurReihe(
  reihe: Pick<Abbuchungsreihe, "amount" | "counterpartyName" | "counterpartyIban">,
  vorlage: BestehenderDauerbeleg,
): boolean {
  if (vorlage.amount !== reihe.amount) return false;
  if (reihe.counterpartyIban !== null && reihe.counterpartyIban === ibanKompakt(vorlage.iban)) return true;
  const gegenpartei = words(reihe.counterpartyName);
  // Kurze Namen wie „O2“ haben kein Wort ab drei Buchstaben, sie zählen nur ganz
  return vorlage.namen.some(
    (name) => [...words(name)].some((wort) => gegenpartei.has(wort)) || (compact(name) !== "" && compact(name) === compact(reihe.counterpartyName)),
  );
}
