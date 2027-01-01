import { formatDate } from "./format.ts";

/* Texte der Karte Zahlungsdienstleister (#1729), ohne Serverfunktionen, damit Tests sie laden können */

const UND = new Intl.ListFormat("de-DE", { type: "conjunction" });

/** „Stripe und PayPal“, ab drei Anbietern „Stripe, PayPal und Mollie“ */
export const anbieterAufzaehlung = (namen: string[]) => UND.format(namen);

/** Ablauf des Zugangs als Tag in Deutschland; ein Zeitpunkt kurz vor Mitternacht UTC ist dort schon der nächste Tag */
export const zugangGueltigBisText = (bis: Date) => ` Der Zugang gilt bis ${formatDate(bis)}.`;

/** Ergebnis von „Bankgutschriften nachholen …“ (#2504): wie viele dazukamen, was schon da war, dahinter die Meldungen des Abrufs */
export function nachgeholtText({ uebernommen, vorhanden, meldungen }: { uebernommen: number; vorhanden: number; meldungen: string[] }): string {
  const neu =
    uebernommen === 0 ? "Keine neuen Bankgutschriften gefunden." : `${uebernommen} ${uebernommen === 1 ? "Bankgutschrift" : "Bankgutschriften"} übernommen.`;
  const schonDa = vorhanden === 0 ? [] : [vorhanden === 1 ? "Eine stand schon im Konto." : `${vorhanden} standen schon im Konto.`];
  return [neu, ...schonDa, ...meldungen].join(" ");
}
