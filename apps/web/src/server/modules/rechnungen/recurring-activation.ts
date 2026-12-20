import { recurrenceDueDates } from "@haben/core";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { loadMailSettings } from "../mail/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { customerEmail } from "./mail-empfaenger.ts";
import { checkDates, mandateForRun, RecurringError, type RecurringInvoice } from "./recurring.ts";
import type { recurringActivationSchema } from "./recurring-schema.ts";

/*
 * Aktivieren und Pausieren einer Vorlage über die REST-API (Recht rechnungen:vorlagen-aktivieren): Ein Dienst, der Abos
 * führt, legt die Vorlage an und schaltet sie selbst ein und aus, aber nur Vorlagen seiner Quelle (externalSource), so
 * wie rechnungen:festschreiben nur Entwürfe seiner Quelle festschreibt. In Haben angelegte Vorlagen haben keine Quelle.
 * Die Rechnungen erzeugt weiter der Lauf (recurring.ts), mit demselben Festschreiben wie bei einer in Haben aktivierten
 * Vorlage. Was den ersten Lauf sicher scheitern ließe, weist schon das Aktivieren ab, denn den Fehler an der Vorlage
 * (lastError) sieht in Haben niemand, der nicht nachschaut.
 */

type Activation = z.output<typeof recurringActivationSchema>;

/** Die Vorlage gehört nicht zur Quelle des Tokens (403) */
export class RecurringSourceMismatch extends RecurringError {}

/** Warum der Versand mit der E-Mail-Vorlage nicht gehen könnte (wie in sendInvoiceMailWithTemplate); sonst null */
async function mailProblem(contactId: string): Promise<string | null> {
  if (!(await loadMailSettings())) return "Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).";
  if (!(await customerEmail({ buyer: null, contactId }))) return "Der Kunde hat keine E-Mail-Adresse.";
  return null;
}

/** Liest die Vorlage gesperrt; eine aus einer anderen oder ohne Quelle weist es ab. null: nicht gefunden */
async function ownTemplate(tx: Tx, id: string, source: string): Promise<RecurringInvoice | null> {
  const r = schema.recurringInvoices;
  const [previous] = await tx.select().from(r).where(eq(r.id, id)).for("update");
  if (previous && previous.externalSource !== source) {
    throw new RecurringSourceMismatch(`Die Vorlage kommt nicht aus der Quelle „${source}“, für die das Token freigegeben ist.`);
  }
  return previous ?? null;
}

/** Termine vor heute, die der Lauf nach dem Aktivieren nachholen würde */
function missedDates(recurring: RecurringInvoice, today: string): string[] {
  const { nextDate, recurrence, anchorDay, endDate } = recurring;
  return recurrenceDueDates(nextDate, recurrence, anchorDay, today, endDate).filter((date) => date < today);
}

function checkMissed(recurring: RecurringInvoice, today: string) {
  const missed = missedDates(recurring, today).length;
  if (missed === 0) return;
  const anzahl = missed === 1 ? "1 verpasster Termin" : `${missed} verpasste Termine`;
  const termin = recurring.nextDate.split("-").reverse().join(".");
  throw new RecurringError(
    `Der nächste Termin (${termin}) liegt in der Vergangenheit: ${anzahl}. Mit nachholen: true erzeugt der Lauf für jeden eine Rechnung; ` +
      "sonst den Termin vorher mit PATCH verschieben. Die Vorlage bleibt, wie sie war.",
    { felder: ["nachholen"] },
  );
}

/**
 * Aktiviert die Vorlage der Quelle `source` und setzt den Ablauf am Termin; ohne Angabe bleibt der gespeicherte. An einer
 * aktiven Vorlage wechselt der Aufruf nur den Ablauf. Steht schon alles so, schreibt er nichts. Verpasste Termine holt er
 * nur mit `nachholen` nach. null: Vorlage nicht gefunden.
 */
export async function activateRecurring(actor: string, id: string, input: Activation, today: string, source: string): Promise<RecurringInvoice | null> {
  return withActor(actor, async (tx) => {
    const previous = await ownTemplate(tx, id, source);
    if (!previous) return null;
    const mode = input.mode ?? previous.mode;
    if (input.sendByMail && mode !== "festschreiben") {
      throw new RecurringError("Per E-Mail gesendet wird nur eine festgeschriebene Rechnung: sendByMail gilt nur mit mode festschreiben.", {
        felder: ["sendByMail"],
      });
    }
    const sendByMail = mode === "festschreiben" && (input.sendByMail ?? previous.sendByMail);
    if (previous.active && previous.mode === mode && previous.sendByMail === sendByMail) return previous;

    checkDates(previous.nextDate, previous.endDate);
    // Eine schon aktive Vorlage holt der Lauf ohnehin nach; nur das Einschalten fragt nach
    if (!previous.active && !input.nachholen) checkMissed(previous, today);
    const problem = sendByMail ? await mailProblem(previous.contactId) : null;
    if (problem) throw new RecurringError(`${problem} Die Vorlage bleibt, wie sie war.`, { felder: ["sendByMail"] });
    if (previous.paymentMethod === "lastschrift") await mandateForRun(previous, previous.nextDate, today, (await loadCompany()).bundesland);

    const r = schema.recurringInvoices;
    const [updated] = await tx.update(r).set({ active: true, mode, sendByMail, lastError: null, updatedAt: new Date() }).where(eq(r.id, id)).returning();
    return updated!;
  });
}

/** Hält die Vorlage der Quelle `source` an; es entstehen keine Rechnungen mehr, bis sie wieder aktiviert wird. null: nicht gefunden. */
export async function pauseRecurring(actor: string, id: string, source: string): Promise<RecurringInvoice | null> {
  return withActor(actor, async (tx) => {
    const previous = await ownTemplate(tx, id, source);
    if (!previous?.active) return previous;
    const r = schema.recurringInvoices;
    const [updated] = await tx.update(r).set({ active: false, updatedAt: new Date() }).where(eq(r.id, id)).returning();
    return updated!;
  });
}
