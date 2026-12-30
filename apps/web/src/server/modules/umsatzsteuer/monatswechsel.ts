import {
  datumDeutsch,
  dauerfristActive,
  dauerfristActiveAt,
  dauerfristFromMonth,
  dueDate,
  formatEuro,
  formatEuroKurz,
  frequencyAt,
  kalenderjahr,
  MONTHS,
  parsePeriodKey,
  periodKey,
  sondervorauszahlungEingetragen,
  sondervorauszahlungTermin,
  VAT_FREQUENCY_LABEL,
  voranmeldungsGrenzen,
  type VatFrequencySetting,
} from "@haben/core";
import { loadCompany, type Company } from "../stammdaten/index.ts";
import { loadDauerfrist } from "./dauerfrist.ts";
import { frequencyOverview, loadFrequencies, voranmeldungenAb } from "./zeitraum.ts";

/** Für Übersicht und Fristen-Mail. Die Fristen bei monatlicher Abgabe sind ein Hinweis, die gespeicherte Einstellung bleibt bestehen. */
export async function monatswechselHinweis(heute: string, firma?: Company, einstellungen?: VatFrequencySetting[]) {
  const year = kalenderjahr(heute);
  const januar = { year, month: 1 };
  const zeitraeume = einstellungen ?? (await loadFrequencies());
  const bisher = frequencyAt(zeitraeume, januar);
  // Ohne abweichende Übernahme ersparen wir der Übersicht die Berechnung aller vier Quartale.
  if (bisher === "monatlich" || zeitraeume.some((z) => z.year === year)) return null;

  const company = firma ?? (await loadCompany());
  const { foundedOn, bundesland } = company;
  // Der Hinweis setzt Buchungen im Vorjahr voraus. Nur ein späterer Beginn aus den Firmendaten verschiebt die erste Frist (#3662).
  const ab = voranmeldungenAb(company, periodKey(januar));
  const ersterMonat = ab > periodKey(januar) ? parsePeriodKey(ab)! : januar;
  if (ersterMonat.year > year) return null;

  const { previousYearTax, suggestion, kleinunternehmer } = await frequencyOverview(year, foundedOn, zeitraeume);
  // § 18 Abs. 2 Satz 2 UStG. Ein Monatsvorschlag allein wegen einer Gründung (Satz 4) betrifft diesen Hinweis nicht.
  const { monthlyAbove } = voranmeldungsGrenzen(year);
  if (suggestion?.frequency !== "monatlich" || previousYearTax === null || previousYearTax <= monthlyAbove) return null;

  const dauerfrist = await loadDauerfrist();
  const faellig = dueDate(ersterMonat, bundesland, dauerfristActiveAt(dauerfrist, ersterMonat));
  const termin = dauerfristActive(dauerfrist, year)
    ? sondervorauszahlungTermin([{ year, fromMonth: 1, frequency: "monatlich" }], year, bundesland, foundedOn, dauerfristFromMonth(dauerfrist, year))
    : null;
  const sonder = termin && periodKey(termin.zeitraum) >= ab ? termin : null;
  const eingetragen = sondervorauszahlungEingetragen(dauerfrist, year);
  const detail = [
    `Steuer ${year - 1} laut Buchungen ${formatEuro(previousYearTax)} (Grenze ${formatEuroKurz(monthlyAbove)}).`,
    `Übernommen wurde „${VAT_FREQUENCY_LABEL[bisher]}“.`,
    sonder &&
      (eingetragen
        ? `Die Sondervorauszahlung zum ${datumDeutsch(sonder.datum)} ist bereits eingetragen.`
        : `Mit Dauerfristverlängerung die Sondervorauszahlung bis ${datumDeutsch(sonder.datum)} anmelden und zahlen.`),
    // Kleinunternehmer nur bei eigener Steuerschuld (§ 18 Abs. 4a UStG).
    `Voranmeldung für ${MONTHS[ersterMonat.month - 1]} bis ${datumDeutsch(faellig)} abgeben${kleinunternehmer ? ", als Kleinunternehmer nur bei selbst geschuldeter Umsatzsteuer" : ""}.`,
    suggestion.unvollstaendig,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    titel: `Umsatzsteuer ${year} monatlich anmelden`,
    detail,
    datum: sonder && !eingetragen && sonder.datum < faellig ? sonder.datum : faellig,
    link: `/umsatzsteuer/${periodKey(ersterMonat)}#ust-fristen`,
  };
}
