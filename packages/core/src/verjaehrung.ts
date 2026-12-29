import { kalenderjahr } from "./wirtschaftsjahr.ts";

/*
 * Regelmäßige Verjährung: drei Jahre (§ 195 BGB) ab dem Schluss des Jahres, in dem der Anspruch entstanden ist
 * (§ 199 Abs. 1 BGB). Haben kennt das nur ungefähr und warnt lieber ein Jahr zu früh als zu spät. Hemmung
 * (§§ 203, 204), Neubeginn (§ 212) und andere Fristen (etwa § 196) sind nicht berücksichtigt.
 */

/** Ab diesem Tag (MM-TT) warnt Haben vor dem Ende des Jahres */
const WARNEN_AB = "10-01";

/**
 * Verjährt die offene Forderung voraussichtlich am 31.12. des Jahres von `heute`? Entstanden ist sie frühestens mit der
 * Leistung und spätestens mit der Fälligkeit; liegen beide in verschiedenen Jahren, warnt Haben in jedem dritten Jahr danach.
 */
export function verjaehrtZumJahresende(leistung: string, faellig: string, heute: string): boolean {
  if (heute.slice(5) < WARNEN_AB) return false;
  const jahr = kalenderjahr(heute);
  const ab = Math.min(kalenderjahr(leistung), kalenderjahr(faellig)) + 3;
  return ab <= jahr && jahr <= kalenderjahr(faellig) + 3;
}
