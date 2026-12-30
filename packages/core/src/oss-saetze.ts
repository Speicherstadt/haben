import type { BasisPoints } from "./money.ts";
import type { OutgoingTaxDetails } from "./outgoing-tax.ts";
import { formatTaxRate } from "./tax-rate.ts";
import { vatTerritory } from "./vat-territories.ts";

/*
 * Umsatzsteuersätze der anderen Mitgliedstaaten für Rechnungen im One-Stop-Shop (§ 18j UStG, #3657), ein Jahreswert (Skill
 * `jahreswerte`). Quelle: „Taxes in Europe Database“ der EU-Kommission, Dienst `retrieveVatRates`, abgerufen am 30.12.2026
 * für den 01.01.2026, 01.07.2026, 01.01.2027 und 15.02.2027 (https://ec.europa.eu/taxation_customs/tedb/). Der Workflow
 * „Jahreswerte prüfen“ vergleicht sie mit dem Dienst (scripts/jahreswerte/oss-saetze.ts).
 *
 * Ohne 0 % und ohne Sätze einzelner Regionen (dort Kategorie REGION, etwa Madeira oder Korsika). Welcher Satz für welche
 * Leistung gilt, entscheidet die Person; Haben schlägt den Normalsatz vor.
 */

/** Sätze eines Landes mit Gültigkeit nach dem Tag der Leistung, `von` und `bis` jeweils einschließlich */
export interface OssZeitraum {
  von: string;
  /** null = ohne Ende */
  bis: string | null;
  /** Normalsatz zuerst, dann die ermäßigten absteigend */
  saetze: readonly [BasisPoints, ...BasisPoints[]];
}

/** Ältere Leistungen rechnet Haben nicht über den One-Stop-Shop ab */
const BEGINN = "2026-01-01";
const seitBeginn = (...saetze: [BasisPoints, ...BasisPoints[]]): OssZeitraum[] => [{ von: BEGINN, bis: null, saetze }];

/** Je Land nach ISO 3166-1 (Griechenland GR, beim Dienst und beim BZSt EL). Eine Zeile nie überschreiben, sondern mit `bis` beenden */
export const OSS_SAETZE: Readonly<Record<string, readonly OssZeitraum[]>> = {
  AT: [
    { von: BEGINN, bis: "2026-06-30", saetze: [2000, 1300, 1000] },
    { von: "2026-07-01", bis: null, saetze: [2000, 1300, 1000, 490] },
  ],
  BE: seitBeginn(2100, 1200, 600),
  BG: seitBeginn(2000, 900),
  CY: seitBeginn(1900, 900, 500, 300),
  CZ: seitBeginn(2100, 1200),
  DK: seitBeginn(2500),
  EE: seitBeginn(2400, 1300, 900),
  ES: seitBeginn(2100, 1000, 400),
  FI: seitBeginn(2550, 1350, 1000),
  FR: seitBeginn(2000, 1000, 550, 210),
  GR: seitBeginn(2400, 1300, 600, 400),
  HR: seitBeginn(2500, 1300, 500),
  HU: seitBeginn(2700, 1800, 500),
  IE: seitBeginn(2300, 1350, 900),
  IT: seitBeginn(2200, 1000, 500, 400),
  LT: seitBeginn(2100, 1200, 500),
  LU: seitBeginn(1700, 1400, 800, 300),
  LV: seitBeginn(2100, 1200, 500),
  MT: seitBeginn(1800, 1200, 700, 500),
  NL: seitBeginn(2100, 900),
  PL: seitBeginn(2300, 800, 500),
  PT: seitBeginn(2300, 1300, 600),
  RO: seitBeginn(2100, 1100),
  SE: seitBeginn(2500, 1200, 600),
  SI: seitBeginn(2200, 950, 500),
  SK: seitBeginn(2300, 1900, 500),
};

/** Alle Sätze, die eine Position tragen darf: die deutschen und im One-Stop-Shop die der anderen Mitgliedstaaten */
const POSITIONSSAETZE: ReadonlySet<number> = new Set([1900, 700, 0, ...Object.values(OSS_SAETZE).flatMap((zeitraeume) => zeitraeume.flatMap((z) => z.saetze))]);
export const istPositionssatz = (rate: number): boolean => POSITIONSSAETZE.has(rate);

/** Sätze des Verbrauchslands am Tag der Leistung, der Normalsatz zuerst; leer, wo es keinen One-Stop-Shop gibt */
export function ossSaetze(land: string | null | undefined, leistungstag: string): readonly BasisPoints[] {
  const zeitraeume = OSS_SAETZE[land?.trim().toUpperCase() ?? ""] ?? [];
  return zeitraeume.find((z) => z.von <= leistungstag && (z.bis === null || leistungstag <= z.bis))?.saetze ?? [];
}

/**
 * Was gegen eine Rechnung im One-Stop-Shop spricht: das Verbrauchsland (`foreignPlace`, nie die Anschrift des Kunden) und die
 * Sätze der Positionen am Tag der Leistung. § 3a Abs. 5 und § 3c Abs. 1 UStG: https://www.gesetze-im-internet.de/ustg_1980/__3c.html
 */
export function ossIssues(place: OutgoingTaxDetails["foreignPlace"] | undefined, leistungstag: string | undefined, rates: readonly BasisPoints[]): string[] {
  if (!place?.country) return ["Für den One-Stop-Shop bitte das Land angeben, in dem die Leistung verbraucht wird"];
  if (!leistungstag) return ["Für den One-Stop-Shop fehlt der Tag der Leistung; nach ihm richtet sich der Steuersatz"];
  const land = place.country.trim().toUpperCase();
  const gebiet = vatTerritory(land, place.postalCode, place.vatTerritory);
  if (gebiet) return [`${gebiet} gehört nicht zum Mehrwertsteuergebiet der EU; der One-Stop-Shop gilt dort nicht`];
  if (!OSS_SAETZE[land])
    return [`${land}: Der One-Stop-Shop gilt nur für Privatkunden in einem anderen EU-Mitgliedstaat; sonst unter „Umsatzsteuer“ eine andere Behandlung wählen`];
  const saetze = ossSaetze(land, leistungstag);
  if (saetze.length === 0) return [`Für Leistungen am ${leistungstag.split("-").reverse().join(".")} kennt Haben keine Steuersätze für ${land}`];
  return [...new Set(rates.filter((rate) => !saetze.includes(rate)))].map(
    (rate) => `${formatTaxRate(rate)} ist am Tag der Leistung kein Umsatzsteuersatz in ${land}; möglich: ${saetze.map(formatTaxRate).join(", ")}`,
  );
}

/**
 * Belege, die Haben im One-Stop-Shop nicht abbildet: Die Erklärung rechnet Fremdwährung mit dem Kurs der EZB am letzten Tag des
 * Quartals um (§ 16 Abs. 6 Satz 4 UStG), die Steuer auf Anzahlungen entsteht mit der Zahlung.
 */
export function ossBelegProbleme({ variant, currency }: { variant: string | null; currency: string }): string[] {
  return [
    ...(variant === null
      ? []
      : ["Abschlags- und Schlussrechnungen im One-Stop-Shop unterstützt Haben noch nicht; stell eine Rechnung über die ganze Leistung"]),
    ...(currency === "EUR" ? [] : ["Rechnungen im One-Stop-Shop gibt es in Haben nur in Euro"]),
  ];
}

/** Einstellungen der Firma zum One-Stop-Shop */
export interface OssFirma {
  /** Teilnahme seit (JJJJ-MM-TT); null = keine */
  ossSeit: string | null;
  /** Steuer des Verbrauchslands auch unter der Schwelle: Verzicht nach § 3a Abs. 5 Satz 4 bzw. § 3c Abs. 4 Satz 2 UStG */
  ossOhneSchwelle: boolean;
}

/** Hat die Firma für Leistungen an diesem Tag auf die Schwelle verzichtet? Dann liegt ihr Ort ab dem ersten Umsatz beim Privatkunden */
export const schwelleVerzichtet = (firma: OssFirma, leistungstag: string): boolean =>
  firma.ossSeit !== null && firma.ossOhneSchwelle && leistungstag >= firma.ossSeit;

/**
 * Warum die Firma eine Leistung an diesem Tag nicht über den One-Stop-Shop abrechnet; null = sie kann. `ueberSchwelle`: Liegen
 * die Umsätze mit dieser Rechnung über 10.000 € oder lagen sie es im Vorjahr (euSchwelleUeberschritten)? Darunter bleibt der
 * Leistungsort in Deutschland, außer nach einem Verzicht: https://www.gesetze-im-internet.de/ustg_1980/__3a.html
 */
export function ossTeilnahmeProblem(firma: OssFirma, leistungstag: string, ueberSchwelle: boolean): string | null {
  if (!firma.ossSeit) return "Trag zuerst unter Einstellungen › Firma ein, seit wann du am One-Stop-Shop teilnimmst";
  if (leistungstag < firma.ossSeit)
    return `Am One-Stop-Shop nimmst du erst seit ${firma.ossSeit.split("-").reverse().join(".")} teil; die Leistung liegt davor`;
  if (ueberSchwelle || firma.ossOhneSchwelle) return null;
  return "Unter der Schwelle von 10.000 € gilt die deutsche Umsatzsteuer; hast du auf die Schwelle verzichtet, trag das unter Einstellungen › Firma ein";
}
