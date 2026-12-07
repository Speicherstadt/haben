import type { Zeitraum } from "./bwa-zeitraum.ts";

/*
 * Kalenderjahr und Wirtschaftsjahr (#701). Jede Stelle mit Jahresbezug wählt eine der beiden Familien.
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

const offen = (): never => {
  throw new Error("noch nicht umgesetzt");
};
export const kalenderjahr = (_datum: string): number => offen();
export const kalenderjahrZeitraum = (_jahr: number): Zeitraum => offen();
export const monatsindex = (_datum: string): number => offen();
export const pruefeWirtschaftsjahrFolge = (_folge: readonly WirtschaftsjahrZeitraum[]): void => offen();
export const wirtschaftsjahrZu = (_datum: string, _e: WirtschaftsjahrEinstellung): Wirtschaftsjahr => offen();
export const wirtschaftsjahreIm = (_jahr: number, _e: WirtschaftsjahrEinstellung): Wirtschaftsjahr[] => offen();
export const wirtschaftsjahr = (_jahr: number, _e: WirtschaftsjahrEinstellung): Wirtschaftsjahr | null => offen();
export const wirtschaftsjahrBis = (_stichtag: string, _e: WirtschaftsjahrEinstellung): Wirtschaftsjahr | null => offen();
