import { type BasisPoints, type Cents, roundHalfAwayFromZero, taxOf } from "./money.ts";
import { monatsendeVon } from "./steuer13b-teilleistungen.ts";

/*
 * Steuer-Rücklage im Einzelunternehmen (#1629): eigener Prozentsatz vom Gewinn für die Einkommensteuer, abzüglich der
 * gezahlten Vorauszahlungen, dazu die offene Gewerbe- und Umsatzsteuer. Eine Einkommensteuer rechnet Haben nicht (#2739).
 */

/** Größter Satz, den Haben annimmt: 100 % */
export const RUECKLAGE_SATZ_MAX: BasisPoints = 10_000;

/** Höchstens so viele Gesellschaften, höchstens so viel Gewinn oder Verlust je Zeile und so lange Bezeichnungen (#4219) */
export const GEWINNANTEILE_MAX = 10;
export const GEWINNANTEIL_MAX: Cents = 100_000_000_000;
export const GEWINNANTEIL_NAME_MAX = 100;

/** Anteil am Gewinn einer Personengesellschaft im ganzen Jahr, geschätzt vom Nutzer; negativ bei einem Verlust (#4219) */
export interface Gewinnanteil {
  bezeichnung: string;
  betrag: Cents;
}

/**
 * Ein geschätzter Jahresbetrag bis `heute` (JJJJ-MM-TT), weil der eigene Gewinn auch nur bis heute zählt (#4219): jeder Monat
 * ein Zwölftel, der laufende nach Tagen. So sind es Ende September genau drei Viertel.
 */
export function jahresbetragBis(betrag: Cents, heute: string): Cents {
  const monat = Number(heute.slice(5, 7));
  const tag = Number(heute.slice(8, 10));
  const tage = Number(monatsendeVon(heute).slice(8, 10));
  return roundHalfAwayFromZero((betrag * ((monat - 1) * tage + tag)) / (12 * tage));
}

export interface RuecklageEingabe {
  /** Steuerlicher Gewinn des laufenden Jahres bis heute, samt Gewinnanteilen aus Gesellschaften (`jahresbetragBis`) */
  gewinn: Cents;
  satz: BasisPoints;
  /** Für das Jahr gezahlte Einkommensteuer, Soli und Kirchensteuer, Erstattungen abgezogen */
  gezahlt: Cents;
  /** Gewerbesteuer laut Werteblatt und für das Jahr gezahlte Vorauszahlungen, abzüglich Erstattungen */
  gewerbe?: { betrag: Cents; gezahlt: Cents } | null;
  /** Offene Umsatzsteuer (`offeneZahllast`) */
  umsatzsteuer: Cents;
  /** Stand der Steuer- und Rücklagekonten; null, wenn keines einen bekannten Stand hat */
  vorhanden: Cents | null;
}

export interface Ruecklage {
  /** Anteil vom Gewinn, 0 € bei einem Verlust */
  anteil: Cents;
  /** Davon noch nicht gezahlt; mehr gezahlt als der Anteil mindert die Umsatzsteuer nicht */
  einkommensteuer: Cents;
  /** Noch für die Gewerbesteuer zurückzulegen */
  gewerbesteuer: Cents;
  bedarf: Cents;
  /** Was auf den Konten fehlt, 0 € heißt gedeckt; null ohne bekannten Kontostand */
  fehlt: Cents | null;
}

export function steuerRuecklage({ gewinn, satz, gezahlt, gewerbe, umsatzsteuer, vorhanden }: RuecklageEingabe): Ruecklage {
  const anteil = taxOf(Math.max(0, gewinn), satz);
  const einkommensteuer = Math.max(0, anteil - gezahlt);
  // Vorauszahlungen gehören zur jeweiligen Steuerschuld (§ 20 Abs. 1 GewStG). Keine Erstattung vorwegnehmen.
  const gewerbesteuer = gewerbe ? Math.max(0, gewerbe.betrag - gewerbe.gezahlt) : 0;
  const bedarf = einkommensteuer + gewerbesteuer + umsatzsteuer;
  return { anteil, einkommensteuer, gewerbesteuer, bedarf, fehlt: vorhanden === null ? null : Math.max(0, bedarf - vorhanden) };
}
