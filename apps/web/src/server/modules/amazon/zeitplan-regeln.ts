import { germanDay } from "@haben/core";

/*
 * Regeln des automatischen Amazon-Abrufs (#2562): Amazon erzeugt Settlement Reports selbst und die SP-API kann sie
 * weder anfordern noch terminieren (https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement).
 * Reports bleiben 90 Tage und die Liste erlaubt 0,0222 Anfragen/s (https://developer-docs.amazon.com/sp-api/reference/getreports).
 * Haben prüft deshalb nur regelmäßig, ob fertige Reports bereitliegen. Das Intervall und die Uhrzeit sagen, wann geprüft
 * wird, nicht wann Amazon liefert. Nach einem Fehler versucht es der nächste Lauf nach etwa einem Tag erneut; ein Lauf
 * am Zeitlimit macht beim nächsten stündlichen Lauf weiter. Die Regeln bleiben ohne Datenbank und ohne Uhr des Servers
 * testbar: `heute` und `jetztStunde` kommen in deutscher Zeit von außen.
 */

export const AMAZON_INTERVALLE = ["taeglich", "woechentlich", "vierzehntaegig"] as const;
export type AmazonIntervall = (typeof AMAZON_INTERVALLE)[number];

/** Vorgabe: täglich ab 06:00 */
export const AMAZON_PRUEF_STUNDE = 6;

const ABSTAND_TAGE: Record<AmazonIntervall, number> = { taeglich: 1, woechentlich: 7, vierzehntaegig: 14 };

/** Nach einem Fehler nach einem Tag erneut, mit Luft zum stündlichen Lauf (wie PSP und Etsy) */
export const WIEDERHOLUNG_MS = 20 * 60 * 60 * 1000;

export interface LetztePruefung {
  /** Zeitpunkt der letzten Prüfung; null: noch nie */
  zeit: Date | null;
  /** Der letzte Lauf meldete einen Fehler */
  fehlgeschlagen: boolean;
  /** Der letzte Lauf endete vorzeitig; der nächste stündliche Lauf macht weiter */
  unvollstaendig: boolean;
}

export interface AmazonZeitplan {
  intervall: AmazonIntervall;
  /** Volle Stunde in deutscher Zeit, ab der geprüft wird */
  stunde: number;
  aktiv: boolean;
  lastCheckAt: Date | null;
  lastError: string | null;
  unvollstaendig: boolean;
}

export interface NaechstePruefung {
  /** Tag in deutscher Zeit (JJJJ-MM-TT) */
  tag: string;
  /** Volle Stunde in deutscher Zeit */
  stunde: number;
}

export function addTage(tag: string, tage: number): string {
  const date = new Date(`${tag}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + tage);
  return date.toISOString().slice(0, 10);
}

/**
 * Ist die Prüfung fällig? `heute` und `jetztStunde` sind deutsche Zeit; der Zeitplan läuft selbst nur stündlich.
 *
 * - Ein vorzeitig beendeter Lauf wird beim nächsten Lauf fortgesetzt, unabhängig von der Uhrzeit.
 * - Nach einem Fehler versucht es der Zeitplan nach etwa einem Tag erneut, auch beim wöchentlichen und 14-tägigen
 *   Intervall.
 * - Sonst wird erst ab der gewählten Stunde geprüft, danach je Intervall ab dem Tag der letzten Prüfung. Ein manueller
 *   Abruf zählt als Prüfung, weil er denselben Stand schreibt.
 */
export function istFaellig(intervall: AmazonIntervall, letzte: LetztePruefung, jetzt: Date, heute: string, jetztStunde: number, stunde: number): boolean {
  if (letzte.unvollstaendig) return true;
  if (letzte.fehlgeschlagen && letzte.zeit && jetzt.getTime() - letzte.zeit.getTime() >= WIEDERHOLUNG_MS) return true;
  if (jetztStunde < stunde) return false;
  if (!letzte.zeit) return true;
  return heute >= addTage(germanDay(letzte.zeit), ABSTAND_TAGE[intervall]);
}

/**
 * Die nächste reguläre Prüfung, die noch aussteht. null heißt: jetzt ist eine Prüfung fällig, der Zeitplan ist
 * aus, oder nach einem Fehler bzw. einem vorzeitigen Ende kommt der nächste Versuch von selbst. Die Oberfläche
 * unterscheidet diese Fälle an `aktiv`, `lastError` und `unvollstaendig`.
 */
export function naechstePruefung(
  intervall: AmazonIntervall,
  letzte: LetztePruefung,
  heute: string,
  jetztStunde: number,
  stunde: number,
  aktiv: boolean,
): NaechstePruefung | null {
  if (!aktiv || letzte.unvollstaendig || letzte.fehlgeschlagen) return null;
  if (!letzte.zeit) return jetztStunde < stunde ? { tag: heute, stunde } : null;
  const ziel = addTage(germanDay(letzte.zeit), ABSTAND_TAGE[intervall]);
  if (heute < ziel) return { tag: ziel, stunde };
  if (heute === ziel && jetztStunde < stunde) return { tag: heute, stunde };
  return null;
}
