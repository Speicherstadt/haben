import type { Zeitraum } from "./bwa-zeitraum.ts";
import { addDays } from "./holidays.ts";

/*
 * Kalenderjahr und Wirtschaftsjahr (#701). Jede Stelle mit Jahresbezug wählt eine der beiden Familien. Das Wirtschaftsjahr
 * ist der Zeitraum, für den die Firma regelmäßig Abschlüsse macht (§ 4a Abs. 1 Satz 2 Nr. 2 EStG, § 7 Abs. 4 Satz 1 KStG),
 * also ihr Geschäftsjahr; wo der Code Geschäftsjahr sagt, ist dasselbe gemeint.
 * Quellen: https://www.gesetze-im-internet.de/estg/__4a.html, https://www.gesetze-im-internet.de/kstg_1977/__7.html,
 * https://www.gesetze-im-internet.de/estdv_1955/__8b.html
 *
 * Die Einstellung entspricht den Firmendaten: Das Wirtschaftsjahr beginnt am 1. des Monats `beginnMonat` (Vorgabe
 * Januar). Eine Umstellung (§ 8b Satz 2 Nr. 2 EStDV) ändert den Beginnmonat ab `ab`,
 * ohne den Beginnmonat davor zu ändern: Sie beginnt dort, wo nach der alten Regel ein Wirtschaftsjahr begonnen hätte, und
 * das erste Wirtschaftsjahr danach endet am nächsten Ende nach der neuen Regel (Rumpfwirtschaftsjahr). Das erste
 * Wirtschaftsjahr beginnt am Gründungstag (§ 8b Satz 2 Nr. 1 EStDV), `company.founded_on` (Bedeutung bei GmbH und UG: #2880);
 * Daten davor gehören zu keinem Wirtschaftsjahr der Firma.
 *
 * Ein Wirtschaftsjahr ist durch sein Ende (`bis`, den Abschlussstichtag) bestimmt. „Jahr“ ist das Kalenderjahr, in dem es
 * endet (§ 4a Abs. 2 Nr. 2 EStG, § 7 Abs. 4 Satz 2 KStG). Nach einer Umstellung können zwei Wirtschaftsjahre im selben
 * Kalenderjahr enden, bei der Umstellung zurück zum Kalenderjahr immer.
 */

export interface WirtschaftsjahrUmstellung {
  /** Erster Tag mit dem neuen Beginnmonat (ISO-Datum, Monatserster) */
  ab: string;
  /** Neuer Beginnmonat, 1–12 */
  beginnMonat: number;
}

export interface WirtschaftsjahrEinstellung {
  /** Monat, in dem das Wirtschaftsjahr beginnt, 1–12 (company.wirtschaftsjahr_beginn) */
  beginnMonat: number;
  /** Gründungstag, Beginn des ersten Wirtschaftsjahres (company.founded_on) */
  gruendung?: string | null;
  /** Umstellungen in zeitlicher Folge */
  umstellungen?: readonly WirtschaftsjahrUmstellung[];
}

export interface Wirtschaftsjahr extends Zeitraum {
  /** Kalenderjahr des Endes */
  jahr: number;
  /** „2026“, wenn Beginn und Ende im selben Kalenderjahr liegen, sonst „2025/26“ */
  bezeichnung: string;
  /** Kürzer als zwölf Monate: bei Gründung oder Umstellung */
  rumpf: boolean;
}

/** Firma mit Kalenderjahr als Wirtschaftsjahr, ohne Gründungstag */
export const WIRTSCHAFTSJAHR_KALENDERJAHR: WirtschaftsjahrEinstellung = { beginnMonat: 1 };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (jahr: number, monat: number, tag: number) => `${jahr}-${pad(monat)}-${pad(tag)}`;
const teile = (datum: string) => datum.split("-").map(Number) as [number, number, number];

/** Kalenderjahr eines ISO-Datums */
export const kalenderjahr = (datum: string): number => teile(datum)[0];

/** Ein gültiges ISO-Datum JJJJ-MM-TT */
const istDatum = (datum: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(datum) && !Number.isNaN(Date.parse(datum)) && new Date(datum).toISOString().slice(0, 10) === datum;

function pruefeMonat(beginnMonat: number): void {
  if (!Number.isInteger(beginnMonat) || beginnMonat < 1 || beginnMonat > 12) {
    throw new RangeError(`Beginnmonat ${beginnMonat} liegt nicht zwischen 1 und 12.`);
  }
}

/**
 * Prüft die Einstellung: Beginnmonate 1–12, Gründungstag ein Datum, Umstellungen aufsteigend, jede an einem regulären
 * Beginn der alten Regel und auf einen anderen Beginnmonat
 */
export function pruefeWirtschaftsjahrEinstellung({ beginnMonat, gruendung, umstellungen = [] }: WirtschaftsjahrEinstellung): void {
  pruefeMonat(beginnMonat);
  if (gruendung != null && !istDatum(gruendung)) throw new RangeError(`Gründungstag ${gruendung} ist kein Datum.`);
  umstellungen.forEach((u, i) => {
    pruefeMonat(u.beginnMonat);
    if (!istDatum(u.ab) || !u.ab.endsWith("-01")) throw new RangeError(`${u.ab} ist kein Monatserster.`);
    const vorher = umstellungen[i - 1];
    if (vorher && u.ab <= vorher.ab) throw new RangeError(`Die Umstellung am ${u.ab} liegt nicht nach ${vorher.ab}.`);
    const alterMonat = vorher?.beginnMonat ?? beginnMonat;
    if (teile(u.ab)[1] !== alterMonat) {
      throw new RangeError(`Die Umstellung am ${u.ab} liegt nicht am Beginn eines Wirtschaftsjahres der alten Regel.`);
    }
    if (u.beginnMonat === alterMonat) throw new RangeError(`Am ${u.ab} ist keine Umstellung: der Beginnmonat bleibt ${u.beginnMonat}.`);
  });
}

function bezeichnung(von: string, bis: string): string {
  const a = kalenderjahr(von);
  const b = kalenderjahr(bis);
  return a === b ? String(b) : `${a}/${String(b % 100).padStart(2, "0")}`;
}

/** Das Wirtschaftsjahr, zu dem ein Datum gehört */
export function wirtschaftsjahrZu(datum: string, einstellung: WirtschaftsjahrEinstellung): Wirtschaftsjahr {
  pruefeWirtschaftsjahrEinstellung(einstellung);
  if (!istDatum(datum)) throw new RangeError(`${datum} ist kein Datum.`);
  const { gruendung } = einstellung;
  if (gruendung && datum < gruendung) throw new RangeError(`${datum} liegt vor der Gründung am ${gruendung}.`);
  const umstellung = einstellung.umstellungen?.findLast((u) => u.ab <= datum);
  const beginnMonat = umstellung?.beginnMonat ?? einstellung.beginnMonat;
  const [j, m] = teile(datum);
  const startJahr = m >= beginnMonat ? j : j - 1;
  const regulaerVon = iso(startJahr, beginnMonat, 1);
  const bis = addDays(iso(startJahr + 1, beginnMonat, 1), -1);
  let von = regulaerVon;
  if (umstellung && umstellung.ab > von) von = umstellung.ab;
  if (gruendung && gruendung > von) von = gruendung;
  return { von, bis, jahr: kalenderjahr(bis), bezeichnung: bezeichnung(von, bis), rumpf: von !== regulaerVon };
}

/** Die Wirtschaftsjahre, die im Kalenderjahr enden: keines (Gründung nach dem letzten Ende), eines oder zwei (Umstellung) */
export function wirtschaftsjahreIm(jahr: number, einstellung: WirtschaftsjahrEinstellung): Wirtschaftsjahr[] {
  const ergebnis: Wirtschaftsjahr[] = [];
  let datum = iso(jahr, 12, 31);
  while (datum >= iso(jahr, 1, 1)) {
    if (einstellung.gruendung && datum < einstellung.gruendung) break;
    const wj = wirtschaftsjahrZu(datum, einstellung);
    if (wj.jahr === jahr) ergebnis.unshift(wj);
    datum = addDays(wj.von, -1);
  }
  return ergebnis;
}

/**
 * Das Wirtschaftsjahr „jahr“ (Kalenderjahr seines Endes); null, wenn darin keines endet. Enden zwei darin, braucht es den
 * Stichtag (wirtschaftsjahrBis).
 */
export function wirtschaftsjahr(jahr: number, einstellung: WirtschaftsjahrEinstellung): Wirtschaftsjahr | null {
  const im = wirtschaftsjahreIm(jahr, einstellung);
  if (im.length > 1) throw new RangeError(`In ${jahr} enden ${im.length} Wirtschaftsjahre; das Wirtschaftsjahr braucht den Stichtag.`);
  return im[0] ?? null;
}

/** Das Wirtschaftsjahr mit diesem Abschlussstichtag; null, wenn an dem Tag keines endet */
export function wirtschaftsjahrBis(stichtag: string, einstellung: WirtschaftsjahrEinstellung): Wirtschaftsjahr | null {
  pruefeWirtschaftsjahrEinstellung(einstellung);
  if (!istDatum(stichtag)) throw new RangeError(`${stichtag} ist kein Datum.`);
  if (einstellung.gruendung && stichtag < einstellung.gruendung) return null;
  const wj = wirtschaftsjahrZu(stichtag, einstellung);
  return wj.bis === stichtag ? wj : null;
}
