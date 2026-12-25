import type { Cents } from "./money.ts";
import { lastMonthOfPeriod, periodKey, type VatPeriod } from "./period.ts";

/** Ein abgelaufener Zeitraum ohne Abgabe */
export interface ZeitraumOhneAbgabe {
  /** Zahllast aus den Buchungen (Kz 83) */
  berechnet: Cents;
  /** Ohne Bezug auf eine Voranmeldung gezahlt, nach seinem Ende und vor dem des nächsten */
  gezahlt: Cents;
}

/** Woraus die offene Umsatzsteuer besteht: die Posten der abgegebenen Voranmeldungen und die abgelaufenen Zeiträume ohne Abgabe */
export interface ZahllastStand<T extends ZeitraumOhneAbgabe = ZeitraumOhneAbgabe> {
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
  /** Zeiträume davor ohne Abgabe, älteste zuerst, etwa bei Dauerfristverlängerung */
  fruehere?: readonly T[];
}

/**
 * Was je Zeitraum offen bleibt. Eine Zahlung ohne Bezug tilgt die älteste Schuld zuerst (§ 225 Abs. 2 AO), aber nur
 * Zeiträume, die schon abgelaufen waren. Eine Erstattung ohne Bezug macht keine neue Schuld.
 */
function offenJeZeitraum(zeitraeume: readonly ZeitraumOhneAbgabe[]): Cents[] {
  const offen: Cents[] = [];
  for (const { berechnet, gezahlt } of zeitraeume) {
    offen.push(Math.max(0, berechnet));
    let rest = Math.max(0, gezahlt);
    for (const [i, betrag] of offen.entries()) {
      const getilgt = Math.min(betrag, rest);
      offen[i] = betrag - getilgt;
      rest -= getilgt;
    }
  }
  return offen;
}

/**
 * Umsatzsteuer, die dem Finanzamt noch zusteht (`offen`): was von abgegebenen Voranmeldungen offen ist, dazu die
 * abgelaufenen Zeiträume ohne Abgabe nach den Buchungen. Der zuletzt abgelaufene zählt nicht, wenn er vor der ersten
 * Voranmeldung aus Haben endete (`vorStart`); bei einer Berichtigung im Entwurf nur, was dazukommt. Eine Erstattung mindert
 * sie nicht, denn das Geld ist noch nicht da. `zeitraumOffen` ist davon der zuletzt abgelaufene ohne Abgabe, `fruehereOffen`
 * sind die früheren, von denen noch etwas offen ist. Dieselbe Rechnung für die Übersicht und die Steuer-Rücklage (#1629).
 */
export function offeneZahllast<T extends ZeitraumOhneAbgabe>(stand: ZahllastStand<T>) {
  const { posten, zeitraum, status, voranmeldungenAb, berechnet, angemeldet = 0, gezahlt, fruehere = [] } = stand;
  const abgegeben = status === "sent";
  const vorStart = status === null && periodKey(lastMonthOfPeriod(zeitraum)) < voranmeldungenAb;
  const ausPosten: Cents = posten.reduce((summe, p) => summe + Math.max(0, p.offen), 0);
  const ohneAbgabe = offenJeZeitraum([...fruehere, { berechnet: abgegeben || vorStart ? 0 : berechnet - angemeldet, gezahlt }]);
  const offen: Cents = ohneAbgabe.reduce((summe, betrag) => summe + betrag, ausPosten);
  return { abgegeben, vorStart, offen, zeitraumOffen: ohneAbgabe.at(-1)!, fruehereOffen: fruehere.filter((_, i) => ohneAbgabe[i]! > 0) };
}
