import { kalenderjahr } from "./wirtschaftsjahr.ts";

/*
 * Regelmäßige Verjährung: drei Jahre (§ 195 BGB) ab dem Schluss des Jahres, in dem der Anspruch entstanden ist
 * (§ 199 Abs. 1 BGB). Haben kennt das nur ungefähr und warnt im Zweifel zu früh. Hemmung (§§ 203, 204),
 * Neubeginn (§ 212, etwa durch eine Teilzahlung) und andere Fristen (etwa § 196) sind nicht berücksichtigt.
 */

/** Ab diesem Tag (MM-TT) warnt Haben vor dem Ende des Jahres */
const WARNEN_AB = "10-01";

/**
 * Verjährt die offene Forderung voraussichtlich am 31.12. des Jahres von `heute`? Entstanden ist sie frühestens mit der
 * Leistung und spätestens mit der Fälligkeit; liegen beide in verschiedenen Jahren, zählt das frühere (#4379, fachlich noch abzustimmen).
 */
export function verjaehrtZumJahresende(leistung: string, faellig: string, heute: string): boolean {
  if (heute.slice(5) < WARNEN_AB) return false;
  return kalenderjahr(heute) === Math.min(kalenderjahr(leistung), kalenderjahr(faellig)) + 3;
}
