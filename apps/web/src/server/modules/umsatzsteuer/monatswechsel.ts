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
  periodKey,
  sondervorauszahlungTermin,
  VAT_FREQUENCY_LABEL,
  voranmeldungsGrenzen,
  type VatFrequencySetting,
} from "@haben/core";
import { loadCompany, type Company } from "../stammdaten/index.ts";
import { loadDauerfrist } from "./dauerfrist.ts";
import { frequencyOverview, loadFrequencies } from "./zeitraum.ts";

/** Für Übersicht und Fristen-Mail. Die Fristen bei monatlicher Abgabe sind ein Hinweis, die gespeicherte Einstellung bleibt bestehen. */
export async function monatswechselHinweis(heute: string, firma?: Company, einstellungen?: VatFrequencySetting[]) {
  const year = kalenderjahr(heute);
  const januar = { year, month: 1 };
  const zeitraeume = einstellungen ?? (await loadFrequencies());
  const bisher = frequencyAt(zeitraeume, januar);
  // Ohne abweichende Übernahme ersparen wir der Übersicht die Berechnung aller vier Quartale.
  if (bisher === "monatlich" || zeitraeume.some((z) => z.year === year)) return null;

  const { foundedOn, bundesland } = firma ?? (await loadCompany());
  const { previousYearTax, suggestion, kleinunternehmer } = await frequencyOverview(year, foundedOn, zeitraeume);
  // § 18 Abs. 2 Satz 2 UStG. Ein Monatsvorschlag allein wegen einer Gründung (Satz 4) betrifft diesen Hinweis nicht.
  const { monthlyAbove } = voranmeldungsGrenzen(year);
  if (suggestion?.frequency !== "monatlich" || previousYearTax === null || previousYearTax <= monthlyAbove) return null;

  const dauerfrist = await loadDauerfrist();
  const faellig = dueDate(januar, bundesland, dauerfristActiveAt(dauerfrist, januar));
  const sonder = dauerfristActive(dauerfrist, year)
    ? sondervorauszahlungTermin([{ year, fromMonth: 1, frequency: "monatlich" }], year, bundesland, foundedOn, dauerfristFromMonth(dauerfrist, year))
    : null;
  const detail = [
    `Steuer ${year - 1} laut Buchungen ${formatEuro(previousYearTax)} (Grenze ${formatEuroKurz(monthlyAbove)}).`,
    `Übernommen wurde „${VAT_FREQUENCY_LABEL[bisher]}“.`,
    sonder && `Mit Dauerfristverlängerung die Sondervorauszahlung bis ${datumDeutsch(sonder.datum)} anmelden und zahlen.`,
    `Voranmeldung für Januar bis ${datumDeutsch(faellig)} abgeben${kleinunternehmer ? ", als Kleinunternehmer nur bei selbst geschuldeter Umsatzsteuer" : ""}.`,
    suggestion.unvollstaendig,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    titel: `Umsatzsteuer ${year} monatlich anmelden`,
    detail,
    datum: sonder && sonder.datum < faellig ? sonder.datum : faellig,
    link: `/umsatzsteuer/${periodKey(januar)}#ust-fristen`,
  };
}
