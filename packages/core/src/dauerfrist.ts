import type { Cents } from "./money.ts";
import { dueDate, isQuarter, lastMonthOfPeriod, type VatPeriod } from "./period.ts";
import type { Bundesland } from "./steuernummer.ts";
import { filingPeriodsOfYear, type VatFrequency, type VatFrequencySetting } from "./voranmeldungszeitraum.ts";

/*
 * Dauerfristverlängerung (§ 46–48 UStDV): Voranmeldung und Vorauszahlung einen Monat später. Wer monatlich abgibt,
 * meldet dafür jedes Jahr eine Sondervorauszahlung an und zahlt sie; angerechnet wird sie in der letzten Voranmeldung des
 * Jahres (Kz 39). Wer vierteljährlich abgibt, beantragt die Verlängerung ohne Sondervorauszahlung.
 */

/**
 * Zeiträume des Jahres mit Voranmeldung: im Jahr des Gründungsdatums (`foundedOn`, JJJJ-MM-TT) erst ab dem Zeitraum, in
 * den die Gründung fällt, denn vorher gibt es keine Voranmeldung (§ 48 Abs. 1 Satz 1, 4 und 5 UStDV); sonst alle. Nicht
 * die erste Buchung: Wer im Lauf des Jahres zu Haben wechselt, hatte vorher schon Voranmeldungen. Abgabeart und Termin
 * der Sondervorauszahlung zählen beide nur diese Zeiträume, damit Karte, Antrag, Fristen und Liquiditätsvorschau gleich
 * entscheiden (Selbstprüfung #2648).
 */
function zeitraeumeAbGruendung(settings: readonly VatFrequencySetting[], year: number, foundedOn: string | null): VatPeriod[] {
  const ab = foundedOn?.startsWith(`${year}-`) ? Number(foundedOn.slice(5, 7)) : 1;
  return filingPeriodsOfYear(settings, year).filter((period) => lastMonthOfPeriod(period).month >= ab);
}

/**
 * Abgabeart des Jahres für die Dauerfristverlängerung: monatlich, sobald einer seiner Zeiträume monatlich ist, auch bei
 * einem Wechsel im Jahr (#2648). Wer monatlich abzugeben hat, bekommt die Verlängerung nur mit einer Sondervorauszahlung
 * auf die Steuer des Kalenderjahres (§ 47 Abs. 1 UStDV), ein ganzes Jahr verlangt die Vorschrift nicht; angerechnet wird
 * sie im letzten Zeitraum mit Verlängerung, auch einem Quartal (§ 48 Abs. 4 UStDV). Sonst vierteljährlich, wenn ein
 * Zeitraum vierteljährlich ist, und ganz befreit keine. Im Gründungsjahr zählen die Zeiträume ab der Gründung
 * (`zeitraeumeAbGruendung`): Monatlich ist ein Jahr genau dann, wenn es einen Termin für die Sondervorauszahlung hat.
 */
export function dauerfristFrequency(settings: readonly VatFrequencySetting[], year: number, foundedOn: string | null): VatFrequency {
  const periods = zeitraeumeAbGruendung(settings, year, foundedOn);
  if (periods.some((period) => !isQuarter(period))) return "monatlich";
  return periods.length > 0 ? "vierteljaehrlich" : "keine";
}

/**
 * Termin der Sondervorauszahlung: der gesetzliche Termin der Voranmeldung für den ersten monatlichen Zeitraum des Jahres,
 * ohne die Verlängerung, verschoben auf den nächsten Werktag (§ 108 Abs. 3 AO); null ohne monatlichen Zeitraum.
 * Ganz monatlich ist das der 10. Februar (§ 48 Abs. 2 UStDV, Abschnitt 18.4 Abs. 3 UStAE). Einen Wechsel auf monatlich
 * im Jahr regeln beide nicht ausdrücklich: Haben nimmt dann die erste Voranmeldung, für die die Verlängerung mit
 * Sondervorauszahlung gilt (§ 48 Abs. 1 Satz 1 UStDV), bei „vierteljährlich, ab April: monatlich“ den 10. Mai (#2648).
 * Im Gründungsjahr zählen die Zeiträume ab der Gründung (`zeitraeumeAbGruendung`), bei Beginn im Juni die Voranmeldung
 * für Juni; ohne Gründungsdatum und in anderen Jahren das ganze Jahr.
 */
export function sondervorauszahlungTermin(
  settings: readonly VatFrequencySetting[],
  year: number,
  bundesland: Bundesland | null,
  foundedOn: string | null,
): { zeitraum: VatPeriod; datum: string } | null {
  const zeitraum = zeitraeumeAbGruendung(settings, year, foundedOn).find((period) => !isQuarter(period));
  return zeitraum ? { zeitraum, datum: dueDate(zeitraum, bundesland) } : null;
}

/** Stand je Jahr: besteht die Verlängerung, und welche Sondervorauszahlung ist für das Jahr angemeldet? */
export interface DauerfristSetting {
  year: number;
  active: boolean;
  /** Angemeldete Sondervorauszahlung in Cent (volle Euro); null ohne Anmeldung (vierteljährlich oder noch offen) */
  sondervorauszahlung: Cents | null;
}

/**
 * Besteht die Dauerfristverlängerung im Jahr? Sie gilt, bis das Finanzamt sie widerruft oder du sie zurücknimmt; ein
 * Jahr ohne eigenen Eintrag übernimmt den letzten davor.
 */
export function dauerfristActive(settings: readonly DauerfristSetting[], year: number): boolean {
  const last = settings
    .filter((s) => s.year <= year)
    .sort((a, b) => a.year - b.year)
    .at(-1);
  return last?.active ?? false;
}

/** Für das Jahr angemeldete Sondervorauszahlung, die in der letzten Voranmeldung abgezogen wird (Kz 39) */
export function sondervorauszahlungFor(settings: readonly DauerfristSetting[], year: number): Cents {
  const own = settings.find((s) => s.year === year);
  return own?.active ? (own.sondervorauszahlung ?? 0) : 0;
}

export interface SondervorauszahlungBasis {
  /** Summe der Vorauszahlungen des Vorjahres (Kz 83 der zuletzt gesendeten Voranmeldungen) */
  vorauszahlungen: Cents;
  /** Im Vorjahr abgezogene Sondervorauszahlung (Kz 39); sie hat die Vorauszahlung im Dezember gemindert */
  angerechnet: Cents;
  /** Monate mit Tätigkeit im Vorjahr, angefangene voll; 12 bei ganzjähriger Tätigkeit */
  months: number;
}

/**
 * Sondervorauszahlung nach § 47 UStDV: ein Elftel der Summe der Vorauszahlungen des Vorjahres (Abs. 1), bei Tätigkeit
 * nur in einem Teil des Vorjahres auf ein Jahr hochgerechnet (Abs. 2). Zur Summe gehört die im Vorjahr angerechnete
 * Sondervorauszahlung, denn um sie war die Vorauszahlung für Dezember gemindert. ELSTER erwartet volle Euro (Kz 38),
 * deshalb abgeschnitten; ein Überschuss ergibt 0.
 */
export function sondervorauszahlung({ vorauszahlungen, angerechnet, months }: SondervorauszahlungBasis): Cents {
  if (months < 1 || months > 12) throw new Error(`Monate mit Tätigkeit 1–12, nicht ${months}`);
  const jahr = ((vorauszahlungen + angerechnet) * 12) / months;
  return Math.max(0, Math.trunc(jahr / 11 / 100) * 100);
}
