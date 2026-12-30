import { kalenderjahr } from "../wirtschaftsjahr.ts";
import { type Dezimal, ganzzahl, kleinster, mal, NULL, runden } from "./dezimal.ts";

/*
 * Altersentlastungsbetrag beim Lohnsteuerabzug (§ 24a und § 39b Abs. 2 Satz 3 EStG,
 * https://www.gesetze-im-internet.de/estg/__24a.html), im PAP die Methode MRE4ALTE mit den Tabellen TAB4 und TAB5.
 */

/**
 * Tabelle aus § 24a Satz 5 EStG, in der Fassung für den Steuerabzug ab 2025 (§ 52 Abs. 26a EStG): Prozentsatz (hier in
 * Tausendsteln) und Höchstbetrag in Euro für das auf die Vollendung des 64. Lebensjahres folgende Kalenderjahr, von 2005
 * bis 2058. `pap-xml.test.ts` gleicht sie mit TAB4 und TAB5 jedes hinterlegten PAP ab.
 */
const ERSTES_TABELLENJAHR = 2005;
export const SATZ_TAUSENDSTEL: readonly number[] = [
  400, 384, 368, 352, 336, 320, 304, 288, 272, 256, 240, 224, 208, 192, 176, 160, 152, 144, 140, 136, 132, 128, 124, 120, 116, 112, 108, 104, 100, 96, 92, 88,
  84, 80, 76, 72, 68, 64, 60, 56, 52, 48, 44, 40, 36, 32, 28, 24, 20, 16, 12, 8, 4, 0,
];
export const HOECHSTBETRAG: readonly number[] = [
  1900, 1824, 1748, 1672, 1596, 1520, 1444, 1368, 1292, 1216, 1140, 1064, 988, 912, 836, 760, 722, 684, 665, 646, 627, 608, 589, 570, 551, 532, 513, 494, 475,
  456, 437, 418, 399, 380, 361, 342, 323, 304, 285, 266, 247, 228, 209, 190, 171, 152, 133, 114, 95, 76, 57, 38, 19, 0,
];

/**
 * Kalenderjahr, das auf die Vollendung des 64. Lebensjahres folgt (AJAHR im PAP): das erste Jahr mit
 * Altersentlastungsbetrag und zugleich das, nach dem sich seine Höhe auf Dauer richtet (§ 24a Satz 3 und 5 EStG). Ein
 * Lebensjahr ist mit Ablauf des Tages vor dem Geburtstag vollendet (§ 187 Abs. 2 Satz 2, § 188 Abs. 2 BGB): Wer am
 * 1. Januar geboren ist, vollendet es schon am 31. Dezember davor.
 */
export function erstesJahrAltersentlastung(geburtsdatum: string): number {
  return kalenderjahr(geburtsdatum) + (geburtsdatum.endsWith("-01-01") ? 64 : 65);
}

/** MRE4ALTE (PAP Seite 17): Altersentlastungsbetrag (ALTE) in Euro auf den Jahresarbeitslohn; ohne Versorgungsbezüge ist ZVBEZJ = 0 */
export function mre4alte(e: { ALTER1: 0 | 1; AJAHR: number }, ZRE4J: Dezimal): Dezimal {
  if (e.ALTER1 === 0) return NULL;
  const zeile = Math.min(Math.max(e.AJAHR - ERSTES_TABELLENJAHR, 0), HOECHSTBETRAG.length - 1);
  return kleinster(runden(mal(ZRE4J, ganzzahl(SATZ_TAUSENDSTEL[zeile]!, 3)), 0, "auf"), ganzzahl(HOECHSTBETRAG[zeile]!));
}
