import type { Cents } from "./money.ts";
import { dueDate, isQuarter, lastMonthOfPeriod, monthsOfPeriod, periodRange, type VatPeriod } from "./period.ts";
import type { Bundesland } from "./steuernummer.ts";
import {
  filingPeriodsOfYear,
  zaehlendeZeitraeume,
  type SchuldetSelbstImZeitraum,
  type VatFrequency,
  type VatFrequencySetting,
} from "./voranmeldungszeitraum.ts";
import { kalenderjahr } from "./wirtschaftsjahr.ts";

/*
 * Dauerfristverlängerung (§ 46–48 UStDV): Voranmeldung und Vorauszahlung einen Monat später. Wer monatlich abgibt,
 * meldet dafür jedes Jahr eine Sondervorauszahlung an und zahlt sie; angerechnet wird sie in der letzten Voranmeldung des
 * Jahres (Kz 39). Wer vierteljährlich abgibt, beantragt die Verlängerung ohne Sondervorauszahlung.
 *
 * Beantragt im Lauf des Jahres, gilt sie erst ab der Voranmeldung, deren gesetzlicher Termin dann noch nicht verstrichen
 * ist (§ 48 Abs. 1 Satz 1 UStDV, #2788). Den Beginn hält `fromMonth` im Eintrag des Jahres fest; null heißt: das ganze
 * Jahr, im Gründungsjahr ab der Gründung.
 */

/**
 * Zeiträume des Jahres mit Voranmeldung: im Jahr des Gründungsdatums (`foundedOn`, JJJJ-MM-TT) erst ab dem Zeitraum, in
 * den die Gründung fällt, denn vorher gibt es keine Voranmeldung (§ 48 Abs. 1 Satz 1, 4 und 5 UStDV); sonst alle. Nicht
 * die erste Buchung: Wer im Lauf des Jahres zu Haben wechselt, hatte vorher schon Voranmeldungen. Abgabeart und Termin
 * der Sondervorauszahlung zählen beide nur diese Zeiträume, damit Karte, Antrag, Fristen und Liquiditätsvorschau gleich
 * entscheiden (Selbstprüfung #2648).
 */
export function dauerfristZeitraeume(settings: readonly VatFrequencySetting[], year: number, foundedOn: string | null): VatPeriod[] {
  const ab = foundedOn?.startsWith(`${year}-`) ? Number(foundedOn.slice(5, 7)) : 1;
  return filingPeriodsOfYear(settings, year).filter((period) => lastMonthOfPeriod(period).month >= ab);
}

/** Davon die Zeiträume ab dem Beginn der Verlängerung; ohne Beginn alle */
function zeitraeumeAbBeginn(settings: readonly VatFrequencySetting[], year: number, foundedOn: string | null, fromMonth: number | null): VatPeriod[] {
  return dauerfristZeitraeume(settings, year, foundedOn).filter((period) => lastMonthOfPeriod(period).month >= (fromMonth ?? 1));
}

/**
 * Erster Zeitraum, für den ein Antrag am `tag` (JJJJ-MM-TT) noch gilt: Zu beantragen ist die Verlängerung bis zu dem
 * Tag, an dem die erste Voranmeldung, für die sie gelten soll, ohne sie abzugeben ist (§ 48 Abs. 1 Satz 1 UStDV), am
 * Wochenende und an Feiertagen bis zum nächsten Werktag (§ 108 Abs. 3 AO). Ein Zeitraum als Kleinunternehmer hat keine
 * Voranmeldung (§ 18 Abs. 1 Satz 1, § 19 Abs. 1 UStG); `kleinunternehmerAm` bekommt seinen letzten Monat. null, wenn im
 * Jahr kein Termin mehr aussteht.
 */
export function ersterZeitraumNachAntrag(
  settings: readonly VatFrequencySetting[],
  year: number,
  { foundedOn, bundesland, tag }: { foundedOn: string | null; bundesland: Bundesland | null; tag: string },
  kleinunternehmerAm: (letzterMonat: VatPeriod) => boolean = () => false,
): VatPeriod | null {
  const mitVoranmeldung = dauerfristZeitraeume(settings, year, foundedOn).filter((period) => !kleinunternehmerAm(lastMonthOfPeriod(period)));
  return mitVoranmeldung.find((period) => dueDate(period, bundesland) >= tag) ?? null;
}

/** Beginn mit diesem Zeitraum, wie er im Eintrag steht: sein erster Monat, beim ersten Zeitraum des Jahres null */
export function fromMonthOfPeriod(settings: readonly VatFrequencySetting[], foundedOn: string | null, period: VatPeriod): number | null {
  const erster = dauerfristZeitraeume(settings, period.year, foundedOn)[0];
  return erster?.month === period.month ? null : monthsOfPeriod(period)[0]!.month;
}

/**
 * Abgabeart des Jahres für die Dauerfristverlängerung: monatlich, sobald einer seiner Zeiträume monatlich ist, auch bei
 * einem Wechsel im Jahr (#2648). Wer monatlich abzugeben hat, bekommt die Verlängerung nur mit einer Sondervorauszahlung
 * auf die Steuer des Kalenderjahres (§ 47 Abs. 1 UStDV), ein ganzes Jahr verlangt die Vorschrift nicht; angerechnet wird
 * sie im letzten Zeitraum mit Verlängerung, auch einem Quartal (§ 48 Abs. 4 UStDV). Sonst vierteljährlich, wenn ein
 * Zeitraum vierteljährlich ist, und ganz befreit keine. Im Gründungsjahr zählen die Zeiträume ab der Gründung
 * (`dauerfristZeitraeume`), sonst die ab dem Beginn der Verlängerung (`fromMonth`): Monatlich ist ein Jahr genau dann,
 * wenn es einen Termin für die Sondervorauszahlung hat.
 */
export function dauerfristFrequency(settings: readonly VatFrequencySetting[], year: number, foundedOn: string | null, fromMonth: number | null): VatFrequency {
  const periods = zeitraeumeAbBeginn(settings, year, foundedOn, fromMonth);
  if (periods.some((period) => !isQuarter(period))) return "monatlich";
  return periods.length > 0 ? "vierteljaehrlich" : "keine";
}

/**
 * Termin der Sondervorauszahlung: der gesetzliche Termin der Voranmeldung für den ersten monatlichen Zeitraum des Jahres,
 * ohne die Verlängerung, verschoben auf den nächsten Werktag (§ 108 Abs. 3 AO); null ohne monatlichen Zeitraum.
 * Ganz monatlich ist das der 10. Februar (§ 48 Abs. 2 UStDV, Abschnitt 18.4 Abs. 3 UStAE). Einen Wechsel auf monatlich
 * im Jahr regeln beide nicht ausdrücklich: Haben nimmt dann die erste Voranmeldung, für die die Verlängerung mit
 * Sondervorauszahlung gilt (§ 48 Abs. 1 Satz 1 UStDV), bei „vierteljährlich, ab April: monatlich“ den 10. Mai (#2648).
 * Im Gründungsjahr zählen die Zeiträume ab der Gründung (`dauerfristZeitraeume`), bei Beginn im Juni die Voranmeldung
 * für Juni; ohne Gründungsdatum und in anderen Jahren das ganze Jahr. Gilt die Verlängerung erst ab einem späteren
 * Zeitraum (`fromMonth`), ist die Sondervorauszahlung mit dem Antrag anzumelden und zu zahlen (§ 48 Abs. 1 Satz 4 und 5
 * UStDV), also spätestens zu dessen Termin (#2788).
 */
export function sondervorauszahlungTermin(
  settings: readonly VatFrequencySetting[],
  year: number,
  bundesland: Bundesland | null,
  foundedOn: string | null,
  fromMonth: number | null,
): { zeitraum: VatPeriod; datum: string } | null {
  const zeitraum = zeitraeumeAbBeginn(settings, year, foundedOn, fromMonth).find((period) => !isQuarter(period));
  return zeitraum ? { zeitraum, datum: dueDate(zeitraum, bundesland) } : null;
}

/** Stand je Jahr: besteht die Verlängerung, und welche Sondervorauszahlung ist für das Jahr angemeldet? */
export interface DauerfristSetting {
  year: number;
  active: boolean;
  /** Angemeldete Sondervorauszahlung in Cent (volle Euro); null ohne Anmeldung (vierteljährlich oder noch offen) */
  sondervorauszahlung: Cents | null;
  /** Erster Monat des ersten Zeitraums mit Verlängerung (3. Quartal: 7); null: das ganze Jahr bzw. ab der Gründung */
  fromMonth: number | null;
}

/**
 * Besteht die Dauerfristverlängerung im Jahr? Sie gilt, bis das Finanzamt sie widerruft oder du sie zurücknimmt; ein
 * Jahr ohne eigenen Eintrag übernimmt den letzten davor. Ob sie schon für einen Zeitraum gilt, sagt `dauerfristActiveAt`.
 */
export function dauerfristActive(settings: readonly DauerfristSetting[], year: number): boolean {
  const last = settings
    .filter((s) => s.year <= year)
    .sort((a, b) => a.year - b.year)
    .at(-1);
  return last?.active ?? false;
}

/** Beginn der Verlängerung im Jahr aus dessen eigenem Eintrag; ein Folgejahr übernimmt ihn nicht, sie gilt dort ganz */
export function dauerfristFromMonth(settings: readonly DauerfristSetting[], year: number): number | null {
  const own = settings.find((s) => s.year === year);
  return own?.active ? own.fromMonth : null;
}

/** Gilt die Verlängerung für den Zeitraum? Nur dann ist seine Voranmeldung einen Monat später fällig (#2788) */
export function dauerfristActiveAt(settings: readonly DauerfristSetting[], period: VatPeriod): boolean {
  return dauerfristActive(settings, period.year) && lastMonthOfPeriod(period).month >= (dauerfristFromMonth(settings, period.year) ?? 1);
}

/** Eine Anmeldung über 0 € zählt ebenso. Die Verlängerung gilt weiter, die Anmeldung nur für dieses Jahr (§ 48 Abs. 2 UStDV). */
export function sondervorauszahlungEingetragen(settings: readonly DauerfristSetting[], year: number): boolean {
  return settings.some((s) => s.year === year && s.active && s.sondervorauszahlung !== null);
}

/** Für das Jahr angemeldete Sondervorauszahlung, die in der letzten Voranmeldung abgezogen wird (Kz 39) */
export function sondervorauszahlungFor(settings: readonly DauerfristSetting[], year: number): Cents {
  const own = settings.find((s) => s.year === year);
  return own?.active ? (own.sondervorauszahlung ?? 0) : 0;
}

/**
 * Jahre, deren Sondervorauszahlung gezahlt ist. `zahlungen` sind die Buchungen auf ihrem Konto je Kalenderjahr, netto; ein
 * Jahr ohne Zahlung fehlt. Es zählt das Jahr der Zahlung, mit einer Ausnahme: Beginnt die Verlängerung im Dezember, ist die
 * Sondervorauszahlung erst im Januar danach fällig (§ 48 Abs. 1 UStDV). Dann deckt eine Zahlung zuerst, was für das
 * Vorjahr noch offen ist, und erst was darüber hinausgeht, zählt für ihr eigenes Jahr (#2788).
 */
export function gezahlteSondervorauszahlungen(input: {
  zahlungen: ReadonlyMap<number, Cents>;
  dauerfrist: readonly DauerfristSetting[];
  frequencies: readonly VatFrequencySetting[];
  bundesland: Bundesland | null;
  foundedOn: string | null;
}): Set<number> {
  const { zahlungen, dauerfrist, frequencies, bundesland, foundedOn } = input;
  const offenImFolgejahr = (year: number): Cents => {
    const termin = sondervorauszahlungTermin(frequencies, year, bundesland, foundedOn, dauerfristFromMonth(dauerfrist, year));
    if (!termin || kalenderjahr(termin.datum) === year) return 0;
    return Math.max(0, sondervorauszahlungFor(dauerfrist, year) - (zahlungen.get(year) ?? 0));
  };
  return new Set(
    [...zahlungen].flatMap(([year, netto]) => {
      const vorjahr = offenImFolgejahr(year - 1);
      if (vorjahr === 0) return [year];
      return netto > vorjahr ? [year - 1, year] : [year - 1];
    }),
  );
}

export interface SondervorauszahlungBasis {
  /** Summe der Vorauszahlungen des Vorjahres (Kz 83 der zuletzt gesendeten Voranmeldungen) */
  vorauszahlungen: Cents;
  /** Im Vorjahr abgezogene Sondervorauszahlung (Kz 39); sie hat die Vorauszahlung im Dezember gemindert */
  angerechnet: Cents;
  /** Monate mit Tätigkeit im Vorjahr, angefangene voll; 12 bei ganzjähriger Tätigkeit (`monateMitTaetigkeit`) */
  months: number;
}

export interface TaetigkeitsBeginn {
  /** Gründungsdatum aus den Firmendaten (JJJJ-MM-TT): die tatsächliche Aufnahme der Tätigkeit */
  foundedOn: string | null;
  /** Tag der ersten Buchung im Journal, ohne stornierte Eröffnungen */
  ersteBuchung: string | null;
  /** Beginnen die Buchungen mit einer Eröffnungsbuchung? Sie übernimmt die Bestände eines älteren Betriebs */
  eroeffnung: boolean;
  /** Zeiträume, deren Voranmeldung den Beginn vorziehen kann; mit Gründungsdatum nur die mit einer Vorauszahlung */
  abgegeben: readonly VatPeriod[];
}

/**
 * Monate mit Tätigkeit im Vorjahr für die Hochrechnung (§ 47 Abs. 2 UStDV), angefangene voll; null ohne Tätigkeit im
 * Vorjahr, dann zählen die Vorauszahlungen des Jahres selbst (§ 47 Abs. 3 UStDV). Beginn ist das Gründungsdatum, nicht
 * die erste Buchung: Wer erst später bucht oder im Lauf des Jahres zu Haben wechselt, war vorher schon tätig (#2789).
 * Ohne Gründungsdatum die erste Buchung, außer eine Eröffnungsbuchung übernimmt einen älteren Betrieb (wie beim Vorschlag
 * für den Voranmeldungszeitraum); dann das ganze Jahr.
 *
 * Liegt der Zeitraum der ersten Voranmeldung ganz davor, beginnt die Tätigkeit mit ihm: Ihre Vorauszahlung zählt in der
 * Summe, und hochgerechnet wird die „Summe der Vorauszahlungen dieses Zeitraums“ (§ 47 Abs. 2 Satz 1 UStDV). Eine frühere
 * Buchung allein ändert nichts (Selbstprüfung #3879).
 */
export function monateMitTaetigkeit(year: number, { foundedOn, ersteBuchung, eroeffnung, abgegeben }: TaetigkeitsBeginn): number | null {
  if (foundedOn === null && eroeffnung) return 12;
  const angabe = foundedOn ?? ersteBuchung;
  const ersteVoranmeldung = abgegeben.map(periodRange).toSorted((a, b) => a.start.localeCompare(b.start))[0];
  const beginn = ersteVoranmeldung && (angabe === null || angabe >= ersteVoranmeldung.end) ? ersteVoranmeldung.start : angabe;
  if (beginn === null) return null;
  const beginnJahr = kalenderjahr(beginn);
  if (beginnJahr >= year) return null;
  return beginnJahr === year - 1 ? 13 - Number(beginn.slice(5, 7)) : 12;
}

/**
 * Zeiträume des Vorjahres ab dem Beginn der Tätigkeit (die letzten `months` Monate), für die eine Voranmeldung abzugeben
 * war, aber keine in Haben gesendet oder vermerkt ist (`gesendet`). Befreite Monate zählen nicht, Zeiträume als
 * Kleinunternehmer nur mit selbst geschuldeter Steuer (`zaehlendeZeitraeume`). Fehlen welche, ist die Summe der Vorauszahlungen unvollständig (#2789).
 */
export function fehlendeVoranmeldungen(
  settings: readonly VatFrequencySetting[],
  year: number,
  months: number,
  gesendet: readonly VatPeriod[],
  kleinunternehmerAm: (letzterMonat: VatPeriod) => boolean = () => false,
  schuldetSelbst: SchuldetSelbstImZeitraum = () => false,
): VatPeriod[] {
  const vorjahr = year - 1;
  const da = new Set(gesendet.filter((p) => p.year === vorjahr).map((p) => p.month));
  const faellig = zaehlendeZeitraeume(settings, { year: vorjahr, month: 13 - months }, { year, month: 1 }, kleinunternehmerAm, schuldetSelbst);
  return faellig.filter((p) => !da.has(p.month));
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
