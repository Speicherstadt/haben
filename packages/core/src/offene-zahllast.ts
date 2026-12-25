import type { Cents } from "./money.ts";
import { lastMonthOfPeriod, periodKey, type VatPeriod } from "./period.ts";

/** Woraus die offene Umsatzsteuer besteht: die Posten der abgegebenen Voranmeldungen und der zuletzt abgelaufene Zeitraum */
export interface ZahllastStand {
  /** Offener Betrag je abgegebener Voranmeldung, negativ bei einer Erstattung */
  posten: readonly { offen: Cents }[];
  /** Zuletzt abgelaufener Voranmeldungszeitraum */
  zeitraum: VatPeriod;
  /** Status seiner Voranmeldung; null ohne Entwurf und Abgabe */
  status: "draft" | "sent" | null;
  /** Monat (JJJJ-MM) der ersten Voranmeldung aus Haben */
  voranmeldungenAb: string;
  /** Zahllast des Zeitraums aus den Buchungen (Kz 83) */
  berechnet: Cents;
  /** Davon schon angemeldet, wenn der Entwurf eine abgegebene Voranmeldung berichtigt (§ 153 AO): Das steht in `posten`. Negativ bei einer Erstattung, die schon eingegangen ist */
  angemeldet?: Cents;
  /** Nach seinem Ende schon gezahlt, ohne Bezug auf eine Voranmeldung */
  gezahlt: Cents;
}

/**
 * Umsatzsteuer, die dem Finanzamt noch zusteht (`offen`): was von abgegebenen Voranmeldungen offen ist, dazu der zuletzt
 * abgelaufene Zeitraum nach den Buchungen, solange er nicht abgegeben ist und nicht vor der ersten Voranmeldung aus Haben
 * endete (`vorStart`); bei einer Berichtigung im Entwurf nur, was dazukommt. Eine Erstattung mindert sie nicht, denn das
 * Geld ist noch nicht da. Dieselbe Rechnung für die Übersicht und die Steuer-Rücklage (#1629).
 */
export function offeneZahllast({ posten, zeitraum, status, voranmeldungenAb, berechnet, angemeldet = 0, gezahlt }: ZahllastStand) {
  const abgegeben = status === "sent";
  const vorStart = status === null && periodKey(lastMonthOfPeriod(zeitraum)) < voranmeldungenAb;
  const ausPosten: Cents = posten.reduce((summe, p) => summe + Math.max(0, p.offen), 0);
  const offen: Cents = ausPosten + (abgegeben || vorStart ? 0 : Math.max(0, berechnet - angemeldet - gezahlt));
  return { abgegeben, vorStart, offen };
}
