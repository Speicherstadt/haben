import { filingPeriodOfMonth, frequencyAt, kalenderjahr, kleinunternehmerFuerLeistungstag, monthOfDate, periodLabel } from "@haben/core";
import type { Tx } from "../../db/index.ts";
import { kleinunternehmerStand, loadFrequencies, versteuerungForYear } from "../stammdaten/index.ts";
import type { BillingNote } from "./delivery-note-billable.ts";
import { InvoiceError } from "./invoice-error.ts";

/**
 * Bei Soll entsteht die Steuer mit Ablauf des Voranmeldungszeitraums, in dem geliefert wurde (§ 13 Abs. 1 Nr. 1 Buchst. a
 * Satz 1 UStG); eine Rechnung zählt aber ganz in dem ihres letzten Lieferdatums. Ohne Voranmeldung (befreit) kommt es nur
 * auf das Jahr der Erklärung an. Lieferungen als
 * Kleinunternehmer gehören in keine (§ 18 Abs. 1 Satz 1, § 19 Abs. 1 Satz 2 UStG). `all` ist nach Lieferdatum sortiert.
 */
export async function assertSamePeriod(tx: Tx, all: BillingNote[]): Promise<void> {
  const stand = await kleinunternehmerStand(tx);
  const notes = all.filter((note) => !kleinunternehmerFuerLeistungstag(stand, note.document.deliveryDate));
  const dates = notes.map((note) => note.document.deliveryDate);
  const years = [...new Set(dates.map((date) => kalenderjahr(date)))];
  const modes = await Promise.all(years.map((year) => versteuerungForYear(year, tx)));
  if (!modes.includes("soll")) return;
  const frequencies = await loadFrequencies(tx);
  const periods = dates.map((date) => {
    const month = monthOfDate(date);
    const period = filingPeriodOfMonth(month, frequencyAt(frequencies, month));
    return period ? periodLabel(period) : String(month.year);
  });
  const other = periods.findIndex((period) => period !== periods[0]);
  if (other < 0) return;
  throw new InvoiceError(
    `Die Lieferscheine ${notes[0]!.number} und ${notes[other]!.number} gehören bei Soll-Versteuerung in verschiedene Voranmeldungszeiträume (${periods[0]} und ${periods[other]}). Rechne sie getrennt ab.`,
  );
}
