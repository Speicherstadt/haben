import type { Cents } from "../money.ts";
import { roundedListPrice } from "../private-use.ts";
import type { Bestandteil, LohnDienstwagen } from "./typen.ts";

/*
 * Dienstwagen als laufender Sachbezug nach der Listenpreismethode (#2293). Für private Fahrten gilt § 6 Abs. 1 Nr. 4 Satz 2
 * EStG entsprechend, je Kalendermonat 1 % des inländischen Listenpreises (§ 8 Abs. 2 Satz 2 EStG); kann der Wagen auch für
 * Fahrten zwischen Wohnung und erster Tätigkeitsstätte genutzt werden, kommen je Kalendermonat 0,03 % des Listenpreises für
 * jeden Kilometer der Entfernung hinzu (Satz 3, https://www.gesetze-im-internet.de/estg/__8.html).
 * R 8.1 Abs. 9 Nr. 1 LStR (Lohnsteuer-Handbuch 2026, https://lsth.bundesfinanzministerium.de, § 8 EStG): Listenpreis ist
 * die auf volle 100 € abgerundete Preisempfehlung mit Sonderausstattung und Umsatzsteuer (Satz 6); die Monatswerte gelten
 * auch, wenn der Wagen im Kalendermonat nur zeitweise zur Verfügung steht (Satz 4).
 * Nicht gerechnet: der geminderte Listenpreis für Elektro- und Hybridfahrzeuge (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 1 bis 5 EStG),
 * die Pauschalierung der Fahrten mit 15 % (§ 40 Abs. 2 Satz 2 Nr. 1 EStG), die Bewertung einzelner Fahrten,
 * Familienheimfahrten, das Fahrtenbuch und ein Nutzungsentgelt oder eine Zuzahlung des Arbeitnehmers, die den Wert
 * mindern (R 8.1 Abs. 9 Nr. 4 und 4a LStR).
 */

const ganz = (n: number) => Number.isSafeInteger(n) && n >= 0;
/** Tage werden als Text verglichen; das trägt nur in der Form JJJJ-MM-TT */
const TAG = /^\d{4}-\d{2}-\d{2}$/;

/** Kleinster Listenpreis: Darunter bliebe nach dem Abrunden auf volle 100 € nichts, also ein Sachbezug von 0,00 € */
export const DIENSTWAGEN_LISTENPREIS_MIN: Cents = 100_00;

/** Was an den Angaben zum Dienstwagen nicht stimmt; null = in Ordnung */
export function dienstwagenUngueltig(d: LohnDienstwagen): string | null {
  const pruefungen: [boolean, string][] = [
    [ganz(d.listenpreis) && d.listenpreis >= DIENSTWAGEN_LISTENPREIS_MIN, "Der Listenpreis des Dienstwagens muss ein Betrag in Cent ab 100 € sein"],
    [ganz(d.entfernungKm), "Die Entfernung zur ersten Tätigkeitsstätte muss in vollen Kilometern angegeben sein"],
    [TAG.test(d.ab) && (d.bis === null || TAG.test(d.bis)), "Beginn und Ende des Dienstwagens müssen Tage in der Form JJJJ-MM-TT sein"],
    [d.bis === null || d.bis >= d.ab, "Der Dienstwagen endet vor seinem Beginn"],
  ];
  return pruefungen.find(([gilt]) => !gilt)?.[1] ?? null;
}

/** Der Dienstwagen, wenn er im Monat überlassen ist; angefangene Monate zählen voll */
export function dienstwagenImMonat(d: LohnDienstwagen | null | undefined, monat: { erster: string; letzter: string }): LohnDienstwagen | null {
  if (!d || d.ab > monat.letzter || (d.bis !== null && d.bis < monat.erster)) return null;
  return d;
}

/** Monatswerte: 1 % des abgerundeten Listenpreises und 0,03 % davon je Entfernungskilometer; beides sind immer ganze Cent */
export function dienstwagenSachbezug(d: LohnDienstwagen): { privat: Cents; fahrten: Cents } {
  const preis = roundedListPrice(d.listenpreis);
  return { privat: preis / 100, fahrten: (preis * 3 * d.entfernungKm) / 10_000 };
}

/** Der Sachbezug als Bezüge der Abrechnung, einzeln nach Art (§ 1 Abs. 2 Nr. 1 EBV); die Fahrten nur mit Entfernung */
export function dienstwagenBestandteile(d: LohnDienstwagen): Bestandteil[] {
  const { privat, fahrten } = dienstwagenSachbezug(d);
  const bezug = (bezeichnung: string, betrag: Cents): Bestandteil => ({
    bezeichnung,
    betrag,
    laufend: true,
    steuerpflichtig: true,
    pauschalBesteuert: false,
    // Nur Gesellschafter-Geschäftsführer ohne SV-Pflicht bekommen einen Dienstwagen abgerechnet
    svPflichtig: false,
    gesamtbrutto: true,
    sachbezug: "kfz",
  });
  const zeilen = [bezug("Dienstwagen, private Nutzung (1 %)", privat)];
  if (fahrten > 0) zeilen.push(bezug(`Dienstwagen, Fahrten zur ersten Tätigkeitsstätte (0,03 % je km, ${d.entfernungKm} km)`, fahrten));
  return zeilen;
}

/** Sachbezug Dienstwagen einer Abrechnung: die Summe ihrer so gekennzeichneten Bezüge; 0 ohne Dienstwagen */
export const sachbezugKfzAus = (bestandteile: readonly Bestandteil[]): Cents =>
  bestandteile.reduce((summe, b) => (b.sachbezug === "kfz" ? summe + b.betrag : summe), 0);
