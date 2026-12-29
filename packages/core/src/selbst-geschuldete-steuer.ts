import type { JournalZeile } from "./journal-kennzahlen.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";
import { DATEV_13B_OHNE_SATZ } from "./ust-verrechnung.ts";
import type { UstvaFigures } from "./ustva.ts";

/*
 * Selbst geschuldete Steuer (§ 13b UStG, innergemeinschaftlicher Erwerb) in den Zeilen einer Belegbuchung. Der Lieferant
 * bekommt sie nicht, sie geht mit der Voranmeldung ans Finanzamt: In der EÜR ist sie keine Ausgabe des Belegs. Mit ihr geben
 * auch Kleinunternehmer Voranmeldungen und die Umsatzsteuererklärung ab (§ 18 Abs. 4a UStG).
 */

/** Steuerschlüssel der Bemessungsgrundlage bei selbst geschuldeter Steuer (§ 13b, innergemeinschaftlicher Erwerb) */
export const SELBST_GESCHULDET: ReadonlySet<string> = new Set(["RC13bEU", "RC13bDrittland", "RC13bInland", "IGE19", "IGE7"]);

/** Konten der entstandenen Steuer dazu (Kz 47, 85, 89 und 93), ohne die geparkte (`ustRcNochNichtEntstanden`) */
export const selbstGeschuldeteUstKonten = (kontenrahmen: Kontenrahmen): string[] => [
  ACCOUNTS[kontenrahmen].ustRc,
  DATEV_13B_OHNE_SATZ[kontenrahmen].ust,
  ...Object.values(ACCOUNTS[kontenrahmen].ustIge),
];

/**
 * Ist in einem Zeitraum oder Jahr selbst geschuldete Steuer zu erklären? Auch eine Minderung zählt, etwa eine Gutschrift nach
 * der Voranmeldung: Sie gehört in den Zeitraum der Änderung (§ 17 Abs. 1 Satz 5 und 8 UStG). Hebt sie sich im selben Zeitraum auf, nicht.
 */
export const schuldetSelbst = (f: Partial<Pick<UstvaFigures, "tax89" | "tax93" | "kz47" | "kz85">>): boolean =>
  [f.tax89, f.tax93, f.kz47, f.kz85].some((steuer) => !!steuer);

/**
 * Ob für das Jahr eine Umsatzsteuererklärung abzugeben ist, auf der Seite und bei den Fristen: von Kleinunternehmern ab 2024
 * nur, wenn sie selbst Steuer schulden (`schuldetSelbst`; § 19 Abs. 1 Satz 2, § 18 Abs. 4a UStG)
 */
export const ustErklaerungGeschuldet = (kleinunternehmer: boolean, year: number, eigeneSteuer: boolean): boolean =>
  !kleinunternehmer || year < 2024 || eigeneSteuer;

/** Eine Buchung mit selbst geschuldeter Steuer (§ 13b, innergemeinschaftlicher Erwerb) */
export const mitSelbstGeschuldeterSteuer = (zeilen: readonly Pick<JournalZeile, "taxCode">[]) =>
  zeilen.some((z) => z.taxCode !== null && SELBST_GESCHULDET.has(z.taxCode));

/**
 * Je Zeile, ob sie selbst geschuldete Steuer trägt (§ 13b, Erwerb): die Umsatzsteuer, die Vorsteuer daraus, beide auch
 * geparkt, und ihr nicht abziehbarer Teil (keineVSt). In der EÜR ist nichts davon Ausgabe des Belegs.
 */
export function selbstGeschuldeteSteuerzeilen(kontenrahmen: Kontenrahmen, zeilen: readonly Pick<JournalZeile, "account" | "taxCode">[]): boolean[] {
  const a = ACCOUNTS[kontenrahmen];
  const konten = new Set<string>([
    ...selbstGeschuldeteUstKonten(kontenrahmen),
    a.ustRcNochNichtEntstanden,
    a.vorsteuerRc,
    DATEV_13B_OHNE_SATZ[kontenrahmen].vorsteuer,
    ...Object.values(a.vorsteuerIge),
  ]);
  const selbstGeschuldet = mitSelbstGeschuldeterSteuer(zeilen);
  return zeilen.map(
    (z) => konten.has(z.account) || (z.account === a.vorsteuerNochNichtAbziehbar && z.taxCode === "VSt13b") || (selbstGeschuldet && z.taxCode === "keineVSt"),
  );
}
