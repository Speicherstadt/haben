import { heutigesKonto } from "./kontenaenderungen.ts";
import type { Cents } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";

/**
 * Pauschalen ohne Beleg, die als Betriebsausgabe zählen (§ 4 Abs. 5 EStG):
 * - Tagespauschale für die Arbeit in der Wohnung (Homeoffice, § 4 Abs. 5 Satz 1 Nr. 6c EStG),
 * - Fahrten mit dem privaten Fahrzeug zu Kunden und auf Geschäftsreisen (Kilometersatz nach BRKG),
 * - Verpflegungsmehraufwand auf Geschäftsreisen im In- und Ausland (§ 9 Abs. 4a EStG),
 * - Wege zwischen Wohnung und Betriebsstätte nach der Entfernungspauschale (§ 4 Abs. 5 Satz 1 Nr. 6 Satz 2 EStG
 *   i. V. m. § 9 Abs. 1 Satz 3 Nr. 4 EStG), nicht mit dem Kilometersatz der Fahrten,
 * - Jahrespauschale für das häusliche Arbeitszimmer (§ 4 Abs. 5 Satz 1 Nr. 6b EStG), einmal je Jahr, 1.260 €
 *   ab 2023, um 105 € je vollem Kalendermonat ohne Mittelpunkt gekürzt (#2391).
 * Bezahlt wird privat, deshalb Ausgabe an Privateinlage.
 */

export type PauschaleArt = "homeoffice" | "fahrt" | "verpflegung" | "entfernung" | "arbeitszimmer";

export const PAUSCHALE_LABEL: Record<PauschaleArt, string> = {
  homeoffice: "Homeoffice-Tagespauschale",
  fahrt: "Fahrten mit dem Privatfahrzeug",
  verpflegung: "Verpflegungsmehraufwand",
  entfernung: "Wege zwischen Wohnung und Betriebsstätte",
  arbeitszimmer: "Jahrespauschale häusliches Arbeitszimmer",
};

/**
 * Entfernungspauschale für ein Jahr (§ 9 Abs. 1 Satz 3 Nr. 4 EStG): je Arbeitstag und vollem Kilometer
 * der einfachen Strecke 0,30 €, ab dem 21. Kilometer 0,35 € (2021) bzw. 0,38 € (2022–2025), ab 2026
 * 0,38 € ab dem ersten Kilometer. Mit dem eigenen Auto ohne Höchstbetrag.
 */
export function entfernungspauschale(year: number, tage: number, km: number): Cents {
  const voll = Math.floor(km);
  if (!(tage > 0) || voll <= 0) return 0;
  const fern = year >= 2022 ? 38 : year === 2021 ? 35 : 30;
  const nah = year >= 2026 ? 38 : 30;
  return Math.floor(tage) * (Math.min(voll, 20) * nah + Math.max(0, voll - 20) * fern);
}

/**
 * Jahrespauschale für das häusliche Arbeitszimmer (§ 4 Abs. 5 Satz 1 Nr. 6b EStG): 1.260 € im Jahr, um 105 € je vollem
 * Kalendermonat gekürzt, in dem kein Mittelpunkt der gesamten betrieblichen Tätigkeit lag. Die Vorschrift gilt ab 2023;
 * davor gab es sie nicht. Bei 12 Monaten sind es 1.260 €, bei 11 Monaten 1.155 €.
 */
export function jahrespauschaleArbeitszimmer(year: number, monate: readonly number[]): Cents {
  if (year < 2023) return 0;
  return 10_500 * gueltigeMonate(monate).length;
}

/**
 * Meldung, solange die Jahrespauschale eines Jahres noch nicht gebucht werden kann, sonst null. Sie ermäßigt sich je
 * vollem Kalendermonat ohne Mittelpunkt (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 4 EStG); welche Monate das sind, steht erst am
 * Jahresende fest. Deshalb ab dem 31.12., dem Tag, an dem sie gebucht wird (#2391).
 */
export function jahrespauschaleNochNicht(jahr: number, heute: string): string | null {
  if (heute >= `${jahr}-12-31`) return null;
  return `Die Jahrespauschale ${jahr} kannst du ab dem 31.12.${jahr} buchen. Erst dann steht fest, in welchen Monaten das Arbeitszimmer der Mittelpunkt deiner Arbeit war.`;
}

/** Jeder Kalendermonat 1 bis 12 einmal, in Reihenfolge */
const gueltigeMonate = (monate: readonly unknown[]): number[] =>
  [...new Set(monate.filter((m): m is number => typeof m === "number" && Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);

/** Die Monate einer gebuchten Jahrespauschale aus ihren Details, 1 bis 12 */
export function pauschaleMonateAusDetails(details: Record<string, unknown>): number[] {
  return Array.isArray(details.monate) ? gueltigeMonate(details.monate) : [];
}

/** Tagespauschale je Tag und Höchstzahl der Tage im Jahr: ab 2023 6 € für bis zu 210 Tage (1.260 €), 2020–2022 5 € für 120 Tage */
export function homeofficeSatz(year: number): { proTag: Cents; maxTage: number } | null {
  if (year >= 2023) return { proTag: 600, maxTage: 210 };
  if (year >= 2020) return { proTag: 500, maxTage: 120 };
  return null;
}

/**
 * Kilometer aus einem Eingabefeld: Punkt als Tausenderpunkt, Komma als Dezimaltrenner (wie bei den Fahrten). Für die
 * Entfernungspauschale zählen nur volle Kilometer der einfachen Strecke (§ 9 Abs. 1 Satz 3 Nr. 4 Satz 2 EStG), es wird abgerundet.
 */
export function volleKilometer(eingabe: string): number {
  const km = Number(eingabe.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(km) && km > 0 ? Math.floor(km) : 0;
}

/**
 * Art des Reisetags:
 * - eintaegig: ohne Übernachtung, mehr als 8 Stunden von Wohnung und erster Tätigkeitsstätte weg,
 * - anreise / abreise: An- oder Abreisetag einer Reise mit Übernachtung (ohne Mindestdauer),
 * - ganztag: voller Kalendertag (24 Stunden) unterwegs.
 */
export type Reisetag = "eintaegig" | "anreise" | "abreise" | "ganztag";

export const REISETAG_LABEL: Record<Reisetag, string> = {
  eintaegig: "Eintägig, mehr als 8 Stunden unterwegs",
  anreise: "Anreisetag (mit Übernachtung)",
  abreise: "Abreisetag (mit Übernachtung)",
  ganztag: "Voller Tag (24 Stunden unterwegs)",
};

/** Sätze eines Reisetags: klein für An- und Abreisetag und eintägig mehr als 8 Stunden, gross für 24 Stunden */
export interface VerpflegungSaetze {
  klein: Cents;
  gross: Cents;
}

/** Inland: ab 2020 14 € bzw. 28 €, davor 12 € bzw. 24 €; Ausland in auslandspauschalen.ts */
export function verpflegungSaetze(year: number): VerpflegungSaetze {
  return year >= 2020 ? { klein: 1400, gross: 2800 } : { klein: 1200, gross: 2400 };
}

/**
 * Verpflegungsmehraufwand eines Tages mit den Sätzen des Inlands oder des Landes, das für den Tag maßgebend ist.
 * Bei Gewinneinkünften kürzen Mahlzeiten Dritter die Pauschale nicht (BMF 23.12.2014, BStBl I 2015 S. 26, Rn. 12:
 * https://esth.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-16/XVII/inhalt.html).
 */
export function verpflegungBetrag({ klein, gross }: VerpflegungSaetze, tag: Reisetag): Cents {
  return tag === "ganztag" ? gross : klein;
}

export interface PauschaleKonto {
  konto: string;
  name: string;
}

/**
 * Aufwandskonto je Pauschale; Gegenkonto ist die Privateinlage. Homeoffice auf dem Konto der Tagespauschale, Fahrten und
 * Verpflegung auf den Reisekosten des Unternehmers. Die Wege zur Betriebsstätte auf dem Konto für den abziehbaren Anteil;
 * der DATEV-Kontenrahmen 2026 beschriftet es für Fahrzeuge im Betriebsvermögen und kennt kein eigenes Konto für das
 * Privatfahrzeug. Namen wie im DATEV-Kontenrahmen 2026.
 */
export const PAUSCHALE_KONTEN: Record<PauschaleArt, Record<Kontenrahmen, PauschaleKonto>> = {
  homeoffice: {
    SKR03: { konto: "4287", name: "Tagespauschale für die Tätigkeit in der häuslichen Wohnung" },
    SKR04: { konto: "6347", name: "Tagespauschale für die Tätigkeit in der häuslichen Wohnung" },
  },
  fahrt: {
    SKR03: { konto: "4673", name: "Reisekosten Unternehmer Fahrtkosten" },
    SKR04: { konto: "6673", name: "Reisekosten Unternehmer Fahrtkosten" },
  },
  verpflegung: {
    SKR03: { konto: "4674", name: "Reisekosten Unternehmer Verpflegungsmehraufwand" },
    SKR04: { konto: "6674", name: "Reisekosten Unternehmer Verpflegungsmehraufwand" },
  },
  entfernung: {
    SKR03: { konto: "4678", name: "Fahrten zwischen Wohnung und Betriebsstätte (abziehbarer Anteil)" },
    SKR04: { konto: "6688", name: "Fahrten zwischen Wohnung und Betriebsstätte (abziehbarer Anteil)" },
  },
  // Dasselbe Konto wie die Ausgabenkategorie des Arbeitszimmers (4288/6348): Der Beleganteil und die Jahrespauschale
  // stehen in derselben EÜR-Zeile E6003101. Die Herkunft hält sie im Journal auseinander, nicht das Konto (#2391)
  arbeitszimmer: {
    SKR03: { konto: "4288", name: "Häusliches Arbeitszimmer (abziehbarer Anteil)" },
    SKR04: { konto: "6348", name: "Häusliches Arbeitszimmer (abziehbarer Anteil)" },
  },
};

/**
 * Die Pauschale, die Haben auf dieses Konto bucht oder früher gebucht hat (kontenaenderungen.ts), sonst null. Die
 * Homeoffice-Pauschale steht für Jahre bis 2024 und im Bestand von vor #2015 auf dem Konto des häuslichen Arbeitszimmers;
 * andere Buchungen dort bleiben Arbeitszimmer, deshalb fragt nur, wer eine Pauschale vor sich hat.
 */
export function pauschaleArtDesKontos(kontenrahmen: Kontenrahmen, account: string): PauschaleArt | null {
  const heute = heutigesKonto(kontenrahmen, account, "pauschale");
  for (const [art, konten] of Object.entries(PAUSCHALE_KONTEN) as [PauschaleArt, Record<Kontenrahmen, PauschaleKonto>][])
    if (konten[kontenrahmen].konto === heute) return art;
  return null;
}

/** Nummer und Name der Konten der Pauschalen; die früheren nennt fruehereKontoNamen */
export function pauschaleKontoNamen(kontenrahmen: Kontenrahmen): Record<string, string> {
  return Object.fromEntries(Object.values(PAUSCHALE_KONTEN).map((k) => [k[kontenrahmen].konto, k[kontenrahmen].name]));
}
