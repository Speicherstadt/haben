import type { Cents } from "./money.ts";
import { lastMonthOfPeriod, periodKey, type VatPeriod } from "./period.ts";

/** Ein abgelaufener Zeitraum ohne Abgabe. Zahlungen zählen nach seinem Ende und vor dem Ende des nächsten. */
export interface ZeitraumOhneAbgabe {
  /** Zahllast aus den Buchungen (Kz 83) */
  berechnet: Cents;
  /** An das Finanzamt gezahlt, ohne Bezug auf eine Voranmeldung */
  gezahlt: Cents;
  /** Vom Finanzamt erstattet, ohne Bezug auf eine Voranmeldung */
  erstattet: Cents;
}

/**
 * Woraus die offene Umsatzsteuer besteht: die Posten der abgegebenen Voranmeldungen und die abgelaufenen Zeiträume ohne
 * Abgabe. `berechnet`, `gezahlt` und `erstattet` gehören zum zuletzt abgelaufenen.
 */
export interface ZahllastStand<T extends ZeitraumOhneAbgabe = ZeitraumOhneAbgabe> extends ZeitraumOhneAbgabe {
  /** Offener Betrag je abgegebener Voranmeldung, negativ bei einer Erstattung */
  posten: readonly { offen: Cents }[];
  /** Zuletzt abgelaufener Voranmeldungszeitraum */
  zeitraum: VatPeriod;
  /** Stand seiner Voranmeldung; null, solange es keine gibt */
  status: "draft" | "sent" | null;
  /** Monat, ab dem Voranmeldungen aus Haben kommen (JJJJ-MM) */
  voranmeldungenAb: string;
  /** Bei einer Berichtigung im Entwurf: was davon angemeldet ist und als Posten zählt oder schon erstattet wurde */
  angemeldet?: Cents;
  /** Zeiträume davor ohne Abgabe, älteste zuerst, etwa bei Dauerfristverlängerung */
  fruehere?: readonly T[];
}

const summe = (betraege: readonly Cents[]): Cents => betraege.reduce((s, b) => s + b, 0);

/** Verrechnet eine Zahlung der Reihe nach: was von jedem Betrag bleibt und was von der Zahlung */
function verrechne(betraege: readonly Cents[], zahlung: Cents): { offen: Cents[]; rest: Cents } {
  const offen = betraege.map((betrag, i) => Math.max(0, betrag - Math.max(0, zahlung - summe(betraege.slice(0, i)))));
  return { offen, rest: Math.max(0, zahlung - summe(betraege)) };
}

/**
 * Was je Zeitraum offen bleibt. Eine Zahlung ohne Bezug tilgt die älteste Schuld zuerst (§ 225 Abs. 2 AO), aber nur
 * Zeiträume, die schon abgelaufen waren. Eine Erstattung ohne Bezug gehört zu den Zeiträumen mit Guthaben; was darüber
 * hinausgeht, ist eine zurückgegebene Lastschrift und hebt Zahlungen derselben Zeit auf.
 */
function offenJeZeitraum(zeitraeume: readonly ZeitraumOhneAbgabe[]): Cents[] {
  return zeitraeume.reduce<{ schulden: Cents[]; guthaben: Cents[] }>(
    (stand, { berechnet, gezahlt, erstattet }) => {
      const guthaben = verrechne([...stand.guthaben, Math.max(0, -berechnet)], erstattet);
      const schulden = verrechne([...stand.schulden, Math.max(0, berechnet)], Math.max(0, gezahlt - guthaben.rest));
      return { schulden: schulden.offen, guthaben: guthaben.offen };
    },
    { schulden: [], guthaben: [] },
  ).schulden;
}

/**
 * Umsatzsteuer, die dem Finanzamt noch zusteht (`offen`): was von abgegebenen Voranmeldungen offen ist, dazu die
 * abgelaufenen Zeiträume ohne Abgabe nach den Buchungen. Der zuletzt abgelaufene zählt nicht, wenn er vor der ersten
 * Voranmeldung aus Haben endete (`vorStart`); bei einer Berichtigung im Entwurf nur, was dazukommt. Eine Erstattung mindert
 * sie nicht, denn das Geld ist noch nicht da. `zeitraumOffen` ist davon der zuletzt abgelaufene ohne Abgabe, `fruehereOffen`
 * sind die früheren, von denen noch etwas offen ist. Dieselbe Rechnung für die Übersicht und die Steuer-Rücklage (#1629).
 */
export function offeneZahllast<T extends ZeitraumOhneAbgabe>(stand: ZahllastStand<T>) {
  const { posten, zeitraum, status, voranmeldungenAb, berechnet, angemeldet = 0, gezahlt, erstattet, fruehere = [] } = stand;
  const abgegeben = status === "sent";
  const vorStart = status === null && periodKey(lastMonthOfPeriod(zeitraum)) < voranmeldungenAb;
  const ausPosten = summe(posten.map((p) => Math.max(0, p.offen)));
  const ohneAbgabe = offenJeZeitraum([...fruehere, { berechnet: abgegeben || vorStart ? 0 : berechnet - angemeldet, gezahlt, erstattet }]);
  return {
    abgegeben,
    vorStart,
    offen: ausPosten + summe(ohneAbgabe),
    zeitraumOffen: ohneAbgabe.at(-1)!,
    fruehereOffen: fruehere.filter((_, i) => ohneAbgabe[i]! > 0),
  };
}
