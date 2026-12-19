import { eq } from "drizzle-orm";
import type { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { loadMailSettings } from "../mail/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { customerEmail } from "./mail-empfaenger.ts";
import { checkDates, mandateForRun, RecurringError, type RecurringInvoice } from "./recurring.ts";
import type { recurringActivationSchema } from "./recurring-schema.ts";

/*
 * Aktivieren und Pausieren einer Vorlage über die REST-API (Recht rechnungen:vorlagen-aktivieren): Ein Dienst, der Abos
 * führt, legt die Vorlage an und schaltet sie selbst ein und aus. Die Rechnungen erzeugt weiter der Lauf (recurring.ts),
 * mit demselben Festschreiben wie bei einer in Haben aktivierten Vorlage. Was den ersten Lauf sicher scheitern ließe,
 * weist schon das Aktivieren ab, denn den Fehler an der Vorlage (lastError) sieht in Haben niemand, der nicht nachschaut.
 */

type Activation = z.output<typeof recurringActivationSchema>;

/** Warum der Versand mit der E-Mail-Vorlage nicht gehen könnte (wie in sendInvoiceMailWithTemplate); sonst null */
async function mailProblem(contactId: string): Promise<string | null> {
  if (!(await loadMailSettings())) return "Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).";
  if (!(await customerEmail({ buyer: null, contactId }))) return "Der Kunde hat keine E-Mail-Adresse.";
  return null;
}

/**
 * Aktiviert die Vorlage und setzt den Ablauf am Termin; ohne Angabe bleibt der gespeicherte. An einer aktiven Vorlage
 * wechselt der Aufruf nur den Ablauf. Steht schon alles so, schreibt er nichts. null: Vorlage nicht gefunden.
 */
export async function activateRecurring(actor: string, id: string, input: Activation, today: string): Promise<RecurringInvoice | null> {
  return withActor(actor, async (tx) => {
    const r = schema.recurringInvoices;
    const [previous] = await tx.select().from(r).where(eq(r.id, id)).for("update");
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
    const problem = sendByMail ? await mailProblem(previous.contactId) : null;
    if (problem) throw new RecurringError(`${problem} Die Vorlage bleibt, wie sie war.`, { felder: ["sendByMail"] });
    if (previous.paymentMethod === "lastschrift") await mandateForRun(previous, previous.nextDate, today, (await loadCompany()).bundesland);

    const [updated] = await tx.update(r).set({ active: true, mode, sendByMail, lastError: null, updatedAt: new Date() }).where(eq(r.id, id)).returning();
    return updated!;
  });
}

/** Hält die Vorlage an; es entstehen keine Rechnungen mehr, bis sie wieder aktiviert wird. null: Vorlage nicht gefunden. */
export async function pauseRecurring(actor: string, id: string): Promise<RecurringInvoice | null> {
  return withActor(actor, async (tx) => {
    const r = schema.recurringInvoices;
    const [previous] = await tx.select().from(r).where(eq(r.id, id)).for("update");
    if (!previous?.active) return previous ?? null;
    const [updated] = await tx.update(r).set({ active: false, updatedAt: new Date() }).where(eq(r.id, id)).returning();
    return updated!;
  });
}
