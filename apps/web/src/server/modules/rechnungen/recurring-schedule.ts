import {
  type Bundesland,
  invoiceRecurrenceDueDate,
  invoiceRecurrenceSchedule,
  recurrenceDueDates,
  RECURRING_CALENDAR_ERROR,
  RECURRING_DUE_DATE_ERROR,
} from "@haben/core";
import type { RecurringInvoice } from "./recurring.ts";

/** Plant fällige Rechnungen bis zum Enddatum oder bis zum ersten nicht darstellbaren Termin. */
export function planRecurringRun(recurring: RecurringInvoice, today: string, bundesland: Bundesland | null) {
  const { nextDate, recurrence, anchorDay, endDate, servicePeriod } = recurring;
  const schedule = (date: string) => invoiceRecurrenceSchedule(date, recurrence, servicePeriod, anchorDay);
  function calendarProblem(date: string): string | null {
    if (!schedule(date)) return RECURRING_CALENDAR_ERROR;
    return invoiceRecurrenceDueDate(date, recurring.paymentTermDays, bundesland) ? null : RECURRING_DUE_DATE_ERROR;
  }
  const candidates = recurrenceDueDates(nextDate, recurrence, anchorDay, today, endDate);
  const invalid = candidates.findIndex((date) => calendarProblem(date) !== null);
  const dates = invalid < 0 ? candidates : candidates.slice(0, invalid);
  const last = dates.at(-1);
  const next = last ? schedule(last)!.nextDate : nextDate;
  const ended = endDate !== null && (next === null || next > endDate);
  const calendarError = ended ? null : next ? calendarProblem(next) : RECURRING_CALENDAR_ERROR;
  return { dates, nextDate: next ?? last ?? nextDate, active: !ended && calendarError === null, calendarError };
}
