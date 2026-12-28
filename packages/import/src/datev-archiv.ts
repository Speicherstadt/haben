import { columnReaders, type DatevBooking, normalizeName } from "./datev.ts";
import { parseGermanRate } from "./text.ts";

/** Buchung aus der Ablage im Archiv; Felder ohne eigene Spalte dort kommen aus den Rohwerten */
export function datevBuchungAusArchiv(ablage: Omit<DatevBooking, "costCenter1" | "costCenter2" | "euVatId" | "euTaxRate">): DatevBooking {
  const spalten = columnReaders(Object.keys(ablage.raw).map(normalizeName));
  const werte = Object.values(ablage.raw);
  return {
    ...ablage,
    costCenter1: spalten.kost1Of(werte),
    costCenter2: spalten.kost2Of(werte),
    euVatId: spalten.vatIdOf(werte),
    euTaxRate: parseGermanRate(spalten.taxRateOf(werte)),
  };
}
