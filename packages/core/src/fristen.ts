import { naechsterWerktag } from "./holidays.ts";
import type { Bundesland } from "./steuernummer.ts";
import { wirtschaftsjahrNummer } from "./wirtschaftsjahr.ts";

/**
 * Steuerliche Fristen: Abgabe der Jahreserklärungen ohne Steuerberater, Vorauszahlungen.
 * Fällt eine Frist auf Samstag, Sonntag oder einen Feiertag am Sitz des Finanzamts, endet sie am nächsten
 * Werktag (§ 108 Abs. 3 AO).
 */

/**
 * Abgabefrist für Einkommensteuer-, Umsatzsteuererklärung und Anlage EÜR ohne Steuerberater (§ 149 Abs. 2 AO):
 * 31. Juli des Folgejahres. Für 2020 bis 2023 galten die verlängerten Fristen aus den Corona-Gesetzen.
 */
export function abgabefrist(veranlagungsjahr: number, bundesland: Bundesland | null): string {
  const verlaengert: Record<number, string> = {
    2020: "2021-11-01",
    2021: "2022-10-31",
    2022: "2023-10-02",
    2023: "2024-09-02",
  };
  return naechsterWerktag(verlaengert[veranlagungsjahr] ?? `${veranlagungsjahr + 1}-07-31`, bundesland);
}

/** Vorauszahlungen zur Einkommen- und Körperschaftsteuer: 10. März, Juni, September und Dezember (§ 37 Abs. 1 EStG, § 31 Abs. 1 KStG) */
export function vorauszahlungstermine(year: number, bundesland: Bundesland | null): string[] {
  return ["03", "06", "09", "12"].map((month) => naechsterWerktag(`${year}-${month}-10`, bundesland));
}

/** Gewerbesteuer-Vorauszahlungen: 15. Februar, Mai, August und November (§ 19 Abs. 1 Satz 1 GewStG) */
export function gewerbesteuertermine(year: number, bundesland: Bundesland | null): string[] {
  return ["02", "05", "08", "11"].map((month) => naechsterWerktag(`${year}-${month}-15`, bundesland));
}

/**
 * Die wievielte Vorauszahlung eines Jahres ein Termin ist. Die Tage sind immer dieselben; bei abweichendem Wirtschaftsjahr zählen
 * sie für das Jahr, in dem es endet (§ 19 Abs. 1 Satz 2 GewStG, § 31 Abs. 2 KStG). Die Ausnahme für Betriebe, die schon vor 1986
 * so abschlossen (§ 19 Abs. 1 Satz 3 GewStG), fehlt.
 */
export function vorauszahlungNummer(termin: string, beginnMonat: number): { nummer: number; jahr: number } {
  const monateSeitBeginn = (Number(termin.slice(5, 7)) - beginnMonat + 12) % 12;
  return { nummer: Math.floor(monateSeitBeginn / 3) + 1, jahr: wirtschaftsjahrNummer(termin, beginnMonat) };
}

/**
 * Überfällig ist eine offene Frist ab dem Tag nach ihrem Datum: Am Tag selbst ist noch rechtzeitig („bis zum 10. Tag nach
 * Ablauf“, § 18 Abs. 1 Satz 1 UStG; das Datum ist schon auf den nächsten Werktag verschoben, § 108 Abs. 3 AO). Für die
 * Seite Fristen und die Übersicht (#2103); Erledigtes und Hinweise werden nie überfällig.
 */
export function fristUeberfaellig(frist: { status: "offen" | "erledigt" | "hinweis"; datum: string }, today: string): boolean {
  return frist.status === "offen" && frist.datum < today;
}

/** Tage von heute bis zum Datum; negativ, wenn es vorbei ist */
export function tageBis(isoDate: string, today: string): number {
  return Math.round((Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
