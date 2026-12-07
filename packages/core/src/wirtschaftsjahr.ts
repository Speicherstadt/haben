import type { Zeitraum } from "./bwa-zeitraum.ts";

/*
 * Kalenderjahr und Wirtschaftsjahr (#701). Jede Stelle mit Jahresbezug wählt eine der beiden Familien. Das Wirtschaftsjahr
 * ist der Zeitraum, für den die Firma regelmäßig Abschlüsse macht (§ 4a Abs. 1 Satz 2 Nr. 2 EStG, § 7 Abs. 4 Satz 1 KStG),
 * also ihr Geschäftsjahr; wo der Code Geschäftsjahr sagt, ist dasselbe gemeint.
 *
 * Das Wirtschaftsjahr folgt einer nur anhängbaren Folge von Zeiträumen: Ab `gueltigAb` beginnt es am 1. des Monats
 * `beginnMonat`. Ein späterer Zeitraum ist eine Umstellung (§ 8b Satz 2 Nr. 2 EStDV): Er beginnt dort, wo nach der alten
 * Regel ein Wirtschaftsjahr begonnen hätte, und das erste Wirtschaftsjahr danach endet am nächsten Ende nach der neuen
 * Regel (Rumpfwirtschaftsjahr). Der erste Zeitraum gilt auch vor seinem Datum. Bei Gründung beginnt das erste
 * Wirtschaftsjahr am Gründungstag (§ 8b Satz 2 Nr. 1 EStDV).
 *
 * Ein Wirtschaftsjahr ist durch sein Ende (`bis`, den Abschlussstichtag) bestimmt. „Jahr“ ist das Kalenderjahr, in dem es
 * endet (§ 4a Abs. 2 Nr. 2 EStG, § 7 Abs. 4 Satz 2 KStG). Nach einer Umstellung können zwei Wirtschaftsjahre im selben
 * Kalenderjahr enden, bei der Umstellung zurück zum Kalenderjahr immer.
 */

export interface WirtschaftsjahrZeitraum {
  /** Erster Tag, ab dem die Regel gilt (ISO-Datum, Monatserster) */
  gueltigAb: string;
  /** Monat, in dem das Wirtschaftsjahr beginnt, 1–12 */
  beginnMonat: number;
}

export interface WirtschaftsjahrEinstellung {
  folge: readonly WirtschaftsjahrZeitraum[];
  /** Gründungstag: Beginn des ersten Wirtschaftsjahres; Daten davor gehören zu keinem */
  gruendung?: string;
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
export const WIRTSCHAFTSJAHR_KALENDERJAHR: WirtschaftsjahrEinstellung = { folge: [{ gueltigAb: "1900-01-01", beginnMonat: 1 }] };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (jahr: number, monat: number, tag: number) => `${jahr}-${pad(monat)}-${pad(tag)}`;
const teile = (datum: string) => datum.split("-").map(Number) as [number, number, number];

function tagDavor(datum: string): string {
  const [j, m, t] = teile(datum);
  return new Date(Date.UTC(j, m - 1, t - 1)).toISOString().slice(0, 10);
}

/** Kalenderjahr eines ISO-Datums */
export const kalenderjahr = (datum: string): number => teile(datum)[0];

/** Ein gültiges ISO-Datum JJJJ-MM-TT */
const istDatum = (datum: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(datum) && !Number.isNaN(Date.parse(datum)) && new Date(datum).toISOString().slice(0, 10) === datum;

/**
 * Prüft die Folge: nicht leer, Monate 1–12, aufsteigend, jede Umstellung an einem regulären Beginn der alten Regel und
 * auf einen anderen Beginnmonat
 */
export function pruefeWirtschaftsjahrFolge(folge: readonly WirtschaftsjahrZeitraum[]): void {
  if (folge.length === 0) throw new RangeError("Die Folge der Wirtschaftsjahre ist leer.");
  folge.forEach((z, i) => {
    if (!Number.isInteger(z.beginnMonat) || z.beginnMonat < 1 || z.beginnMonat > 12) {
      throw new RangeError(`Beginnmonat ${z.beginnMonat} liegt nicht zwischen 1 und 12.`);
    }
    if (!istDatum(z.gueltigAb) || !z.gueltigAb.endsWith("-01")) throw new RangeError(`${z.gueltigAb} ist kein Monatserster.`);
    const vorher = folge[i - 1];
    if (!vorher) return;
    if (z.gueltigAb <= vorher.gueltigAb) throw new RangeError(`Die Umstellung am ${z.gueltigAb} liegt nicht nach ${vorher.gueltigAb}.`);
    if (teile(z.gueltigAb)[1] !== vorher.beginnMonat) {
      throw new RangeError(`Die Umstellung am ${z.gueltigAb} liegt nicht am Beginn eines Wirtschaftsjahres der alten Regel.`);
    }
    if (z.beginnMonat === vorher.beginnMonat) throw new RangeError(`Am ${z.gueltigAb} ist keine Umstellung: der Beginnmonat bleibt ${z.beginnMonat}.`);
  });
}

function bezeichnung(von: string, bis: string): string {
  const a = kalenderjahr(von);
  const b = kalenderjahr(bis);
  return a === b ? String(b) : `${a}/${String(b % 100).padStart(2, "0")}`;
}

/** Das Wirtschaftsjahr, zu dem ein Datum gehört */
export function wirtschaftsjahrZu(datum: string, einstellung: WirtschaftsjahrEinstellung): Wirtschaftsjahr {
  const { folge, gruendung } = einstellung;
  pruefeWirtschaftsjahrFolge(folge);
  if (gruendung !== undefined && !istDatum(gruendung)) throw new RangeError(`Gründungstag ${gruendung} ist kein Datum.`);
  if (gruendung && datum < gruendung) throw new RangeError(`${datum} liegt vor der Gründung am ${gruendung}.`);
  const regel = folge.findLast((z) => z.gueltigAb <= datum) ?? folge[0]!;
  const [j, m] = teile(datum);
  const startJahr = m >= regel.beginnMonat ? j : j - 1;
  const regulaerVon = iso(startJahr, regel.beginnMonat, 1);
  const bis = tagDavor(iso(startJahr + 1, regel.beginnMonat, 1));
  let von = regulaerVon;
  if (regel !== folge[0] && regel.gueltigAb > von) von = regel.gueltigAb;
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
    datum = tagDavor(wj.von);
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
  if (einstellung.gruendung && stichtag < einstellung.gruendung) return null;
  const wj = wirtschaftsjahrZu(stichtag, einstellung);
  return wj.bis === stichtag ? wj : null;
}
