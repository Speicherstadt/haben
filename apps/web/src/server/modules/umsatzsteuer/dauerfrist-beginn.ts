import {
  dauerfristActive,
  dauerfristFrequency,
  dauerfristFromMonth,
  dauerfristZeitraeume,
  ersterZeitraumNachAntrag,
  fromMonthOfPeriod,
  kalenderjahrZeitraum,
  lastMonthOfPeriod,
  monthsOfPeriod,
  periodLabel,
  type Bundesland,
  type Cents,
  type DauerfristSetting,
  type VatFrequencySetting,
  type VatPeriod,
} from "@haben/core";
import type { Tx } from "../../db/index.ts";
import { kleinunternehmerHistory, lastDayOfMonth, loadCompany } from "../stammdaten/index.ts";
import { VatError } from "./vat.ts";
import { loadFrequencies } from "./zeitraum.ts";

/*
 * Beginn der Dauerfristverlängerung im Lauf des Jahres (#2788): Sie gilt ab der Voranmeldung, bis zu deren gesetzlichem
 * Termin sie beantragt ist (§ 48 Abs. 1 Satz 1 UStDV). Beim Antrag aus Haben ergibt ihn der Tag, sonst wählst du ihn.
 */

export type Firma = { bundesland: Bundesland | null; foundedOn: string | null };

export const KEINE_BEI_VIERTELJAEHRLICH = "Bei vierteljährlicher Abgabe gibt es keine Sondervorauszahlung";

/**
 * Erster Zeitraum mit Verlängerung nach einem Antrag am `tag`: Besteht sie im Jahr schon, aus eigenem Eintrag oder dem
 * Vorjahr, bleibt es bei ihrem Beginn, auch mit einer berichtigten oder verspäteten Anmeldung. Sonst der erste, dessen
 * Termin noch aussteht; null, wenn alle vorbei sind. Nach einem Wechsel aus § 19 UStG im Jahr zählen nur die Zeiträume
 * danach. Wer am Jahresende noch Kleinunternehmer ist, hat keine; dann zählen alle, sonst hieße es „zu spät“.
 */
export async function beginnNachAntrag(
  settings: readonly DauerfristSetting[],
  frequencies: readonly VatFrequencySetting[],
  year: number,
  { bundesland, foundedOn }: Firma,
  tag: string,
): Promise<VatPeriod | null> {
  if (!dauerfristActive(settings, year)) {
    const kleinunternehmerAm = await kleinunternehmerHistory();
    const gewechselt = !kleinunternehmerAm(kalenderjahrZeitraum(year).bis);
    return ersterZeitraumNachAntrag(
      frequencies,
      year,
      { foundedOn, bundesland, tag },
      (monat) => gewechselt && kleinunternehmerAm(lastDayOfMonth(monat.year, monat.month)),
    );
  }
  const fromMonth = dauerfristFromMonth(settings, year) ?? 1;
  return dauerfristZeitraeume(frequencies, year, foundedOn).find((period) => lastMonthOfPeriod(period).month >= fromMonth) ?? null;
}

/** Beginn aus dem Eintrag von Hand, geprüft an den Zeiträumen des Jahres; der erste davon heißt: das ganze Jahr, also null */
export async function beginnVonHand(
  tx: Tx,
  { year, active, sondervorauszahlung, fromMonth }: { year: number; active: boolean; sondervorauszahlung: Cents | null; fromMonth: number | null },
): Promise<number | null> {
  if (!active || fromMonth === null) return null;
  const { foundedOn } = await loadCompany(tx);
  const frequencies = await loadFrequencies(tx);
  const period = dauerfristZeitraeume(frequencies, year, foundedOn).find((p) => monthsOfPeriod(p)[0]!.month === fromMonth);
  if (!period) {
    throw new VatError(`Im ${periodLabel({ year, month: fromMonth })} beginnt kein Voranmeldungszeitraum. Wähle einen, für den du eine Voranmeldung abgibst.`);
  }
  if (sondervorauszahlung !== null && dauerfristFrequency(frequencies, year, foundedOn, fromMonth) !== "monatlich") {
    throw new VatError(`${KEINE_BEI_VIERTELJAEHRLICH}; für diesen Beginn bleibt der Betrag leer.`);
  }
  return fromMonthOfPeriod(frequencies, foundedOn, period);
}
